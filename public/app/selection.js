// @ts-check
/* The references ticked in the search results, kept from one search to the next with the prices those
 * searches showed. Prices are only ever read while searching: nothing here asks a shop for anything.
 * No DOM and no storage here, so it can be tested on its own. */
import { readHolds, readPacks, readPieces } from './quantity.js';
import { productPage } from './retailers.js';
import { MAX_SELECTED, areaOf, brandOf, record, storeId, text } from './stores.js';
import { normalize } from './text.js';

/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./products.js').Offer} Offer */
/** @typedef {import('./products.js').Results} Results */
/** The last price one store showed for a reference, with what it holds for: `area` is the delivery destination,
 * `catalogue` a price of the store whose mode was not confirmed. `price` is null when the product was unavailable. `url` is the
 * page of the product there, that older prices do not have.
 * @typedef {{store: string, name: string, channel: import('./retailers.js').Channel, area: string, catalogue: boolean,
 *   price: number | null, unit: string, url?: string, at: string}} SeenPrice */
/** `quantity` is the text of the packaging; `holds`, in the basket, what the visitor said a package holds. `numbers` are the names
 * that retailers give the product besides its barcode, as `shopNumber` writes them: it is known by them where the barcode is missing.
 * @typedef {{id: string, numbers?: string[], name: string, brand: string, quantity: string, holds?: import('./quantity.js').Holds, prices: SeenPrice[]}} Reference */

export const MAX_REFERENCES = 50;
/** One per store that can be chosen, so that no price of a chosen store is ever left out. */
const MAX_PRICES = MAX_SELECTED;
const MAX_NUMBERS = 10;
/** A list that is shared cuts them there. */
const COMPARED_NAME = 200, COMPARED_BRAND = 100, COMPARED_QUANTITY = 100;

/**
 * GS1 keeps these prefixes for numbers a shop gives itself (counter, fruit, variable weight): two shops may
 * use the same one for two products.
 * @param {string} ean
 */
export function ownNumber(ean) {
  // An 8-digit number stays one when it is written with zeros in front.
  const short = ean.replace(/^0+/, '');
  return short.length <= 8 ? /^[02]/.test(short.padStart(8, '0')) : /^(?:02|04|2)/.test(ean.padStart(14, '0').slice(1));
}

/** The retailer's own number of a product (Auchan), which names it in that retailer only. Empty when it gives none.
 * @param {string} brand @param {Pick<Offer, 'reference'>} offer */
const shopNumber = (brand, { reference }) => (reference ? `${brand}:${reference}` : '');

/**
 * What names a product from one search and one store to the next: its EAN, the key of every product, in any shop. The
 * retailer's own number only stands for it while the EAN is not known, or when that EAN only means something in one shop.
 * Possible EANs never decide.
 * @param {string} brand The retailer. @param {Pick<Offer, 'ean' | 'reference'>} offer
 */
export function referenceId(brand, offer) {
  const ean = offer.ean.padStart(14, '0');
  return offer.ean && !ownNumber(offer.ean) ? `ean:${ean}` : shopNumber(brand, offer) || `${brand}:${ean}`;
}

/** Whether a product is named by a number that a shop gives itself. @param {string} id From `referenceId`. */
export const shopOwn = id => /^(?!ean:)[^:]+:\d+$/.test(id);

/** A text as two stores of one retailer may both write it: neither case, punctuation nor the space of « 1 kg » count. Accents do:
 * « pâté » is not « pâte ». @param {string} text */
const written = text => text.normalize('NFC').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ')
  .replace(/(\d) (?=\p{L})/gu, '$1').replace(/(\p{L}) (?=\d)/gu, '$1').trim();
/** @param {{name: string}} product */
const nameOf = ({ name }) => written(name.slice(0, COMPARED_NAME));

/** The brands of a product. Neither case nor accents count: a brand is often written both ways.
 * @param {{brand: string}} product */
const brandsOf = ({ brand }) => [...new Set(normalize(brand.slice(0, COMPARED_BRAND)).split(/[,;]/).map(written).filter(Boolean))];
/** « Coca-Cola » is « CocaCola ». @param {string} brand */
const solid = brand => brand.replace(/ /g, '');

/** What a package holds, by weight or volume, by packs and by pieces: each is null when its text does not say it for certain.
 * @param {{quantity: string}} product */
function packed({ quantity }) {
  const text = quantity.slice(0, COMPARED_QUANTITY), read = readPacks(text);
  return { amount: read && `${read.milli / 1000} ${read.unit}`, about: !!read?.about, packs: read && read.count > 1 ? read.count : null, pieces: readPieces(text) };
}

/** What tells a product from all the others. A number that a shop gives itself may name two products in two stores of one
 * retailer: the name, the brand and what a package holds have to be the same too, or a price would be counted for another product. « 1 kg »
 * is « 1 000 g », but « 4 x 125 g » is not « 2 x 250 g »: pieces may be wanted. Nor is « 500 g environ » « 500 g »: totals are not
 * worked out alike. What is not sure, such as a brand or a content that
 * one of them does not state, keeps them apart. Every other number is enough.
 * @param {{id: string, name: string, brand: string, quantity: string}} product `id` is from `referenceId`. */
export function keyOf(product) {
  if (!shopOwn(product.id)) return product.id;
  const { amount, about, packs, pieces } = packed(product), text = product.quantity.slice(0, COMPARED_QUANTITY);
  // « 6 tranches 180 g » says more than its pieces: the whole text is then compared.
  const counted = pieces && (text.match(/\d+/g)?.length ?? 0) < 2;
  return [product.id, nameOf(product), brandsOf(product).map(solid).sort().join(', '), amount ? `${about ? 'environ ' : ''}${amount} ${packs ?? ''} ${pieces ?? ''}` : counted ? `${pieces} piece` : `${written(text.replace(/[~≈]/g, ' environ '))} ${pieces ?? ''}`].join(' | ');
}

/** Whether two products of one number, whose keys differ, may still be one: an accent, a brand or a content that only one of them
 * writes, or a brand that the other one says in more words.
 * @param {{name: string, brand: string, quantity: string}} a @param {{name: string, brand: string, quantity: string}} b */
function alike(a, b) {
  const one = packed(a), other = packed(b), words = nameOf(a).split(' '), others = nameOf(b).split(' ');
  /** @param {string} word @param {string} next */
  const same = (word, next) => word === next || (normalize(word) === normalize(next) && (word === normalize(word) || next === normalize(next)));
  /** Whether one brand has every word of the other. @param {string} one @param {string} other */
  const within = (one, other) => one.split(' ').every(word => other.split(' ').includes(word));
  const brands = brandsOf(a), theirs = brandsOf(b);
  const branded = !brands.length || !theirs.length || brands.some(one => theirs.some(other => solid(one) === solid(other) || within(one, other) || within(other, one)));
  const count = one.pieces ?? one.packs, theirCount = other.pieces ?? other.packs;
  return branded && (!one.amount || !other.amount || one.amount === other.amount) && (!count || !theirCount || count === theirCount)
    && words.length === others.length && words.every((word, at) => same(word, others[at]));
}

/** The keys of the offers, which never change: they are asked for again with each answer of a store. @type {WeakMap<Offer, string>} */
const keys = new WeakMap();

/** The offers of a number that the same store gave for certain to another product since: prices of the past. They are neither shown,
 * proposed nor ticked. One that the store showed again since stays. A date to come is a clock that was wrong.
 * @param {readonly Shown[]} shown All the results to look at, several for a store. @param {number} [now] @returns {Set<Offer>} */
export function superseded(shown, now = Date.now()) {
  /** By store, destination and number. @type {Map<string, {offer: Offer, key: string, at: string}[]>} */
  const numbers = new Map();
  for (const { store, result } of shown) {
    const place = `${storeId(store)} ${areaOf(store)} `;
    for (const offer of result.items) {
      if (offer.reference || !offer.ean || !ownNumber(offer.ean)) continue;
      const id = referenceId(store.brand, offer), key = keys.get(offer) ?? keyOf({ ...offer, id }), all = numbers.get(place + id) ?? [];
      keys.set(offer, key);
      all.push({ offer, key, at: offer.at ?? result.observedAt });
      numbers.set(place + id, all);
    }
  }
  /** @type {Set<Offer>} */
  const gone = new Set();
  for (const all of numbers.values()) {
    /** Each product of the number, when it was shown last. @type {Map<string, {offer: Offer, at: string}>} */
    const last = new Map();
    for (const { offer, key, at } of all) if (Date.parse(at) <= now && !(at <= (last.get(key)?.at ?? ''))) last.set(key, { offer, at });
    if (last.size < 2) continue;
    const past = new Set([...last].filter(([key, { offer, at }]) => [...last].some(([other, since]) => other !== key && since.at > at && !alike(offer, since.offer))).map(([key]) => key));
    for (const { offer, key } of all) if (past.has(key)) gone.add(offer);
  }
  return gone;
}

/** The references with what the kept results say last of one that a shop numbers itself, in each store: its price, or that the
 * number names another product there. What is not sure says nothing, nor does a date to come: that clock was wrong. The order of the
 * results changes nothing, nor does doing it again. The same references when nothing changes.
 * @param {readonly Reference[]} references @param {Reference} reference One of them.
 * @param {readonly {store: Store, results: Results, offer: Offer, key: string}[]} seen What the stores showed under its number,
 * each with its own key.
 * @param {number} now @returns {readonly Reference[]} */
export function correct(references, reference, seen, now) {
  const wanted = keyOf(reference);
  /** @type {Map<string, {store: Store, results: Results, area: string, same: boolean, at: string, offer: Offer}[]>} */
  const stores = new Map();
  for (const { store, results, offer, key } of seen) {
    const same = key === wanted, at = offer.at ?? results.observedAt, id = storeId(store);
    if (Date.parse(at) > now || (!same && alike(reference, offer))) continue;
    const all = stores.get(id) ?? [];
    all.push({ store, results: { ...results, items: [offer] }, area: areaOf(store), same, at, offer });
    stores.set(id, all);
  }
  let next = references;
  for (const [id, all] of stores) {
    all.sort((a, b) => (a.at !== b.at ? (a.at < b.at ? 1 : -1) : Number(b.same) - Number(a.same) || Number(b.offer.available) - Number(a.offer.available)
      || (a.offer.price ?? 0) - (b.offer.price ?? 0) || (a.offer.unit_price_label + a.area < b.offer.unit_price_label + b.area ? 1 : -1)));
    // A store that delivers shows what it has for one destination: another one says nothing of this price.
    const area = reference.prices.find(seen => seen.store === id)?.area ?? all.find(one => one.same)?.area, last = all.find(one => one.area === area);
    if (last) next = observe(next, last.store, last.results, now);
  }
  return next;
}

/** The EAN that names each number of a retailer, by all that was read and is kept: the same product is shown with its EAN by one
 * search and without it by another. A doubt names nothing (an empty string): a number with two EANs, or an EAN with two numbers
 * of one retailer. Whatever joins products has to use one same table, or what is on screen is not what a tick keeps.
 * @param {readonly Shown[]} shown @param {readonly Reference[]} [references] @returns {Map<string, string>} */
export function codeLinks(shown, references = []) {
  /** @type {Map<string, string>} */
  const links = new Map();
  /** @param {string} number @param {string} id */
  const tell = (number, id) => { if (number && id.startsWith('ean:')) links.set(number, (links.get(number) ?? id) === id ? id : ''); };
  for (const { id, numbers = [] } of references) for (const number of numbers) tell(number, id);
  for (const { store, result } of shown) for (const offer of result.items) tell(shopNumber(store.brand, offer), referenceId(store.brand, offer));
  /** The numbers of each EAN at each retailer. @type {Map<string, string[]>} */
  const numbers = new Map();
  for (const [number, id] of links) if (id) { const key = `${number.split(':', 1)[0]} ${id}`; numbers.set(key, [...numbers.get(key) ?? [], number]); }
  for (const twins of numbers.values()) if (twins.length > 1) for (const number of twins) links.set(number, '');
  return links;
}

/** The EAN of a product that is known by one, as the shops write it, otherwise empty. @param {string} id */
export const eanOfId = id => (id.startsWith('ean:') ? id.slice('ean:'.length).replace(/^(?:0{6}(?=\d{8}$)|0(?=\d{13}$))/, '') : '');

/** The offers of one store, each with its EAN when a link gives it. An EAN that another product of them has already is a doubt, and
 * so are possible EANs without this one.
 * @param {string} brand @param {readonly Offer[]} offers @param {ReadonlyMap<string, string>} links @returns {Offer[]} */
export function withCodes(brand, offers, links) {
  const taken = new Map(offers.map(offer => [referenceId(brand, offer), offer.reference]));
  return offers.map(offer => {
    const id = offer.ean ? '' : links.get(shopNumber(brand, offer));
    if (!id || (offer.ean_options.length && !offer.ean_options.some(ean => `ean:${ean.padStart(14, '0')}` === id)) || (taken.get(id) ?? offer.reference) !== offer.reference) return offer;
    taken.set(id, offer.reference);
    return { ...offer, ean_options: [], ean: eanOfId(id) };
  });
}

/** The numbers of two references that are one product. @param {Reference} a @param {Reference} b @returns {{numbers?: string[]}} */
export function bothNumbers(a, b) {
  const numbers = [...new Set([...a.numbers ?? [], ...b.numbers ?? []])].slice(0, MAX_NUMBERS);
  return numbers.length ? { numbers } : {};
}

/** Two references that are one product: the last price of each store, and all that was said of it. @param {Reference} a @param {Reference} b @returns {Reference} */
function joined(a, b) {
  const prices = new Map(a.prices.map(price => [price.store, price]));
  for (const price of b.prices) if (!((prices.get(price.store)?.at ?? '') >= price.at)) prices.set(price.store, price);
  const holds = { ...b.holds, ...a.holds };
  return { ...a, ...bothNumbers(a, b), ...(Object.keys(holds).length && { holds }), prices: [...prices.values()].slice(-MAX_PRICES) };
}

/** The references that were kept under the number of a retailer, under their EAN once it is known. The same selection when it
 * changes nothing. @param {readonly Reference[]} selection @param {ReadonlyMap<string, string>} links @returns {readonly Reference[]} */
export function recode(selection, links) {
  if (!selection.some(({ id }) => links.get(id))) return selection;
  /** @type {Map<string, Reference>} */
  const all = new Map();
  for (const reference of selection) {
    const id = links.get(reference.id) || reference.id, before = all.get(id);
    const one = id === reference.id ? reference : { ...reference, id, numbers: [...new Set([...reference.numbers ?? [], reference.id])].slice(0, MAX_NUMBERS) };
    all.set(id, before ? joined(before, one) : one);
  }
  return [...all.values()];
}

/**
 * The selection with this offer added, still without a price: `observe` adds those of the results on screen.
 * @param {readonly Reference[]} selection @param {string} brand @param {Offer} offer
 * @returns {readonly Reference[]}
 */
export function addReference(selection, brand, offer) {
  const id = referenceId(brand, offer), number = shopNumber(brand, offer);
  if (selection.length >= MAX_REFERENCES || selection.some(r => r.id === id)) return selection;
  return [...selection, { id, ...(number && number !== id && { numbers: [number] }), name: offer.name, brand: offer.brand, quantity: offer.quantity, prices: [] }];
}

/** What one store shows on screen. @typedef {{store: Store, result: Results}} Shown */
/** @typedef {import('./by-product.js').Product} Product */

/** Whether what was read at a date stands against what was read at another. A date to come is a clock that was wrong: it
 * does not hold. @param {string} known @param {string} at @param {number} now */
export const holds = (known, at, now) => known >= at && Date.parse(known) <= now;

/**
 * The selection with the prices one store just showed: a later search that comes across a ticked reference
 * renews its price without asking the shop for more. A store that gives the number of a reference to another product does
 * not sell that reference under it: if a price was kept for it there, it becomes unavailable. In doubt, it stays as it is.
 * The same selection when it changes nothing.
 * @param {readonly Reference[]} selection @param {Store} store @param {Results} results @param {number} [now]
 * @param {ReadonlyMap<string, string>} [links] From `codeLinks`, for results and references that were not joined with it yet: one kept
 * under the number of a retailer takes its EAN.
 * @returns {readonly Reference[]}
 */
export function observe(selection, store, results, now = Date.now(), links = new Map()) {
  const id = storeId(store);
  const named = withCodes(store.brand, results.items, links).map(offer => ({ id: referenceId(store.brand, offer), offer })), before = recode(selection, links);
  const offers = new Map(named.map(({ id, offer }) => [keyOf({ ...offer, id }), offer]));
  let changed = before !== selection;
  const next = before.map(one => {
    const known = one.prices.find(p => p.store === id), offer = offers.get(keyOf(one));
    if (!offer) {
      const others = known ? named.filter(({ id }) => id === one.id) : [], at = others[0]?.offer.at ?? results.observedAt;
      // The price was the one of that other product. Not just taken out: it would come back from those who share the list.
      if (!known || !others.length || others.some(({ offer }) => alike(one, offer)) || (known.at === at ? known.price === null : holds(known.at, at, now))) return one;
      changed = true;
      const { url: _, ...rest } = known;
      return { ...one, prices: one.prices.map(seen => (seen === known ? { ...rest, price: null, unit: '', at } : seen)) };
    }
    const at = offer.at ?? results.observedAt, number = shopNumber(store.brand, offer);
    const numbered = !number || number === one.id || one.numbers?.includes(number) || (one.numbers?.length ?? 0) >= MAX_NUMBERS;
    const reference = numbered ? one : { ...one, numbers: [...one.numbers ?? [], number] };
    changed ||= !numbered;
    // Results still on screen may be older than the price kept.
    if (known && holds(known.at, at, now)) return reference;
    changed = true;
    /** @type {SeenPrice} */
    const seen = { store: id, name: store.name, channel: store.channel,
      area: areaOf(store), catalogue: results.catalogue, price: offer.available ? offer.price : null, unit: offer.available ? offer.unit_price_label : '', url: offer.url, at };
    return { ...reference, prices: [...reference.prices.filter(p => p.store !== id), seen].slice(-MAX_PRICES) };
  });
  return changed ? next : selection;
}

/** The prices of one reference, cheapest first, then the stores where it was unavailable.
 * @param {Reference} reference */
export function sortedPrices(reference) {
  return [...reference.prices].sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity) || a.name.localeCompare(b.name, 'fr'));
}

/** @param {unknown} value @returns {SeenPrice | null} */
function parsePrice(value) {
  if (!record(value) || !text(value.store, 2500) || !text(value.name, 250) || (value.channel !== 'drive' && value.channel !== 'delivery') ||
      !text(value.area, 120, 0) || typeof value.catalogue !== 'boolean' || !text(value.unit, 100, 0) || !text(value.at, 40) || Number.isNaN(Date.parse(value.at)) ||
      (value.price !== null && (typeof value.price !== 'number' || !Number.isFinite(value.price) || value.price <= 0 || value.price >= 10000))) return null;
  const url = productPage(brandOf(value.store), value.url);
  return { store: value.store, name: value.name, channel: value.channel, area: value.area, catalogue: value.catalogue, price: value.price, unit: value.unit, ...(url && { url }), at: value.at };
}

/** References read back from storage, field by field. @param {unknown} value @returns {Reference[]} */
export function readReferences(value) {
  if (!Array.isArray(value)) return [];
  /** @type {Map<string, Reference>} */
  const references = new Map();
  for (const item of value) {
    if (references.size >= MAX_REFERENCES) break;
    if (!record(item) || !text(item.id, 60) || references.has(item.id) || !text(item.name, 250) || !text(item.brand, 150, 0) ||
        !text(item.quantity, 100, 0) || !Array.isArray(item.prices)) continue;
    /** @type {Map<string, SeenPrice>} */
    const prices = new Map();
    for (const price of item.prices.slice(0, MAX_PRICES).map(parsePrice)) if (price) prices.set(price.store, price);
    const holds = readHolds(item.holds), numbers = item.id.startsWith('ean:') && Array.isArray(item.numbers) ? [...new Set(item.numbers.filter(number => text(number, 60) && !number.startsWith('ean:')))].slice(0, MAX_NUMBERS) : [];
    references.set(item.id, { id: item.id, ...(numbers.length && { numbers }), name: item.name, brand: item.brand, quantity: item.quantity, ...(holds && { holds }), prices: [...prices.values()] });
  }
  return [...references.values()];
}
