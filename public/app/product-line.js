// @ts-check
/* One product as a line says it: its name, what tells it from the others, and what each store asks for it. And what the views of an
 * article need around their lines: which ones stand first, the quantity as it is typed, the products that a tick keeps.
 * No DOM and no storage here, so it can be tested on its own. */
import { compare, shopNames } from './by-product.js';
import { eanOf, nutriScore } from './off.js';
import { MOST, unitPrice } from './quantity.js';
import { heldLabel } from './rules.js';
import { addReference, keyOf, observe, sortedPrices } from './selection.js';
import { storeId } from './stores.js';
import { modeName, price } from './words.js';

/** @typedef {import('./by-product.js').Product} Product */
/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./selection.js').Shown} Shown */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./quantity.js').Unit} Unit */
/** @typedef {import('./quantity.js').Need} Need */
/** What one store asks. `cents` is null when the product is unavailable there, `url` empty when its page is not known, `low` true
 * for the lowest price when the stores do not all ask the same. @typedef {{store: string, name: string, url: string, cents: number | null,
 *   at: string, catalogue: boolean, low: boolean}} Price */
/** `key` tells the line from the others on screen, `id`, from `keyOf`, is the product that a tick keeps. `score` is what a record of Open Food Facts adds.
 * @typedef {{key: string, id: string, name: string, note: string, score: string, prices: Price[]}} Line */
/** The lines that are always there, those behind « Voir N autres produits », those that do not look like the article, and those that the
 * visitor does not want. @typedef {{top: string[], rest: string[], away: string[], out: string[]}} Placed */
/** What the visitor chooses a quantity in: kilograms and litres are only a way to type grams and millilitres.
 * @typedef {'pack' | 'g' | 'kg' | 'ml' | 'l' | 'piece'} Choice */

/** How many products stand before « Voir N autres produits ». */
export const FIRST = 5;
/** @type {readonly Choice[]} */
export const CHOICES = ['pack', 'g', 'kg', 'ml', 'l', 'piece'];
export const CHOICE_NAME = { pack: 'paquet(s)', g: 'g', kg: 'kg', ml: 'ml', l: 'l', piece: 'pièces' };
/** How the products are sorted, in the words of a sentence. @type {Record<Unit, string>} */
export const PER = { g: 'au kilo', ml: 'au litre', piece: 'à la pièce' };
const ONE = { g: 'le kilo', ml: 'le litre', piece: 'la pièce' };
const plain = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3, useGrouping: false });
const grouped = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

/** The name of each store as a price says it: the shortest that tells it from the others, with its mode when two stores of one
 * retailer differ by it. @param {readonly Store[]} stores @returns {Map<string, string>} By `storeId`. */
export function storeNames(stores) {
  const names = shopNames(stores);
  return new Map(stores.map(store => { const { name, mode } = names.get(storeId(store)) ?? { name: store.name, mode: false }; return [storeId(store), mode ? `${name} ${modeName[store.channel]}` : name]; }));
}

/** The lowest price for a kilogram, a litre or a piece among what the stores write, in `unit` when one of them uses it.
 * @param {readonly string[]} labels @param {Unit | null} [unit] @returns {string} Empty when none can be read. */
export function forOne(labels, unit) {
  const read = labels.flatMap(label => unitPrice(label) ?? []), by = read.find(one => one.unit === unit)?.unit ?? read[0]?.unit;
  if (!by) return '';
  const lowest = Math.min(...read.filter(one => one.unit === by).map(one => one.price / one.per * (by === 'piece' ? 1000 : 1_000_000)));
  return `${price(lowest * 100)} ${ONE[by]}`;
}

/** @param {readonly Price[]} prices Cheapest first. @returns {Price[]} */
function ranked(prices) {
  const known = prices.flatMap(({ cents }) => cents ?? []), low = Math.min(...known);
  return prices.map(one => ({ ...one, low: known.length > 1 && low < Math.max(...known) && one.cents === low }));
}

/** @param {(string | undefined)[]} parts */
const note = parts => parts.filter(Boolean).join(' · ');

/**
 * A product that the stores show now.
 * @param {Product} product @param {ReadonlyMap<string, string>} names From `storeNames`. @param {ReadonlySet<string>} loose The stores whose mode is
 * not confirmed. @param {Unit | null} unit What the products are sorted by. @param {import('./match.js').Facts} [facts] @param {import('./rules.js').Rules} [rules]
 * @param {boolean} [unknown] Whether nobody says if it is what these ask. @returns {Line}
 */
export function productLine(product, names, loose, unit, facts, rules, unknown = false) {
  const sales = compare(product), { offer } = product.sales[0], answer = facts?.(eanOf(product));
  return { key: product.key, id: product.key, name: offer.name, score: note([nutriScore(answer), heldLabel(rules, answer), unknown ? 'composition inconnue' : '']),
    note: note([offer.brand, offer.quantity, forOne(sales.filter(sale => sale.cents !== null).map(sale => sale.offer.unit_price_label), unit)]),
    prices: ranked(sales.map(({ store, offer: { url }, cents, at }) => ({ store: storeId(store), name: names.get(storeId(store)) ?? store.name, url, cents, at, catalogue: loose.has(storeId(store)), low: false }))) };
}

/** A product that the visitor ticked and that no store shows now: what was last seen of it.
 * @param {Reference} reference @param {ReadonlyMap<string, string>} names @param {Unit | null} unit @returns {Line} */
export function referenceLine(reference, names, unit) {
  const prices = sortedPrices(reference);
  return { key: `kept ${keyOf(reference)}`, id: keyOf(reference), name: reference.name, score: '',
    note: note([reference.brand, reference.quantity, forOne(prices.filter(seen => seen.price !== null).map(seen => seen.unit), unit)]),
    prices: ranked(prices.map(seen => ({ store: seen.store, name: names.get(seen.store) ?? seen.name, url: seen.url ?? '', cents: seen.price === null ? null : Math.round(seen.price * 100), at: seen.at,
      catalogue: seen.catalogue, low: false }))) };
}

/** What a tick keeps of these products: each with the price of every store that shows it now.
 * @param {readonly Product[]} products @param {readonly Shown[]} shown @returns {readonly Reference[]} */
export function asReferences(products, shown) {
  /** @type {readonly Reference[]} */
  let references = [];
  for (const { sales: [{ store, offer }] } of products) references = addReference(references, store.brand, offer);
  for (const { store, result } of shown) references = observe(references, store, result);
  return references;
}

/** No line anywhere. @returns {Placed} */
export const nowhere = () => ({ top: [], rest: [], away: [], out: [] });
/** Whether there is a line somewhere. @param {Placed | null} placed */
export const isPlaced = placed => !!placed && Object.values(placed).some(keys => keys.length);

/**
 * Where each line stands. The first ones of `main` are always there, with what is ticked and what the visitor ticked and no store
 * shows any more (`kept`); the others wait behind a button, and `away` and `out` each behind a fold. While a search goes on (`frozen`), what
 * is on screen stays where it is and what comes is put after it: the page is sorted again when the search ends. Without a search,
 * a line that stood first stays there, whatever is ticked since.
 * @param {Placed | null} before What is on screen, if anything. @param {{main: readonly string[], more: readonly string[], away: readonly string[],
 *   out: readonly string[], kept: readonly string[]}} now
 * The keys of the lines, sorted. @param {ReadonlySet<string>} ticked @param {boolean} frozen @returns {Placed}
 */
export function arrange(before, now, ticked, frozen) {
  const all = [...now.kept, ...now.main, ...now.more, ...now.away, ...now.out], here = new Set(all);
  const placed = nowhere();
  /** @param {string} key @returns {keyof Placed} */
  const wanted = key => (ticked.has(key) || now.kept.includes(key) ? 'top' : now.away.includes(key) ? 'away' : now.out.includes(key) ? 'out' : 'rest');
  if (before && frozen) {
    for (const group of /** @type {const} */ (['top', 'rest', 'away', 'out'])) placed[group] = before[group].filter(key => here.has(key));
    const known = new Set([...placed.top, ...placed.rest, ...placed.away, ...placed.out]);
    for (const key of all) {
      if (known.has(key)) continue;
      const group = wanted(key);
      placed[group === 'rest' && now.main.includes(key) && placed.top.length < FIRST ? 'top' : group].push(key);
    }
    return placed;
  }
  const first = new Set([...now.main.slice(0, FIRST), ...(before?.top ?? [])]);
  // The products that suit come before what was only kept: it is the order of the prices.
  for (const key of [...now.main, ...now.more, ...now.away, ...now.out, ...now.kept]) placed[first.has(key) && !now.out.includes(key) ? 'top' : wanted(key)].push(key);
  return placed;
}

/** Where each line stands once a product has another name on screen: the EAN that just came, in the place of the number of its
 * retailer. @param {Placed} placed @param {ReadonlyMap<string, string>} names The new key of each former one. @returns {Placed} */
export function renamed(placed, names) {
  /** @type {Set<string>} */
  const seen = new Set();
  /** @param {readonly string[]} keys */
  const group = keys => keys.map(key => names.get(key) ?? key).filter(key => !seen.has(key) && seen.add(key));
  return { top: group(placed.top), rest: group(placed.rest), away: group(placed.away), out: group(placed.out) };
}

/** The article that follows this one in the list. @template {{id: string}} T @param {readonly T[]} items @param {string} id @returns {T | undefined} */
export function following(items, id) {
  const at = items.findIndex(item => item.id === id);
  return at < 0 ? undefined : items[at + 1];
}

const SUFFIX = new Map(/** @type {[string, Choice][]} */ ([['kg', 'kg'], ['kilo', 'kg'], ['kilos', 'kg'], ['g', 'g'], ['gr', 'g'], ['l', 'l'], ['litre', 'l'], ['litres', 'l'], ['ml', 'ml']]));
/** @type {Record<Choice, {unit: import('./quantity.js').NeedUnit, times: number}>} */
const STORED = { pack: { unit: 'pack', times: 1 }, g: { unit: 'g', times: 1 }, kg: { unit: 'g', times: 1000 }, ml: { unit: 'ml', times: 1 }, l: { unit: 'ml', times: 1000 }, piece: { unit: 'piece', times: 1 } };

/**
 * What was typed for the quantity wanted. « 1,5 » in kilograms is 1500 g; a unit written after the number counts before the one
 * chosen. `need` is null without a number: one package counts then. `refusal` says why a number is not taken.
 * @param {string} raw @param {Choice} choice @returns {{need: Need | null, choice: Choice, refusal: string}}
 */
export function typedNeed(raw, choice) {
  const typed = raw.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!typed) return { need: null, choice, refusal: '' };
  const [, digits = '', suffix = ''] = typed.match(/^(\d[\d ]*(?:[.,]\d+)?) ?([a-z]*)\.?$/) ?? [];
  const said = suffix ? SUFFIX.get(suffix) : choice;
  if (!digits || !said) return { need: null, choice, refusal: 'Écrivez un nombre, par exemple 2 ou 1,5.' };
  const { unit, times } = STORED[said], amount = Math.round(Number(digits.replace(/ /g, '').replace(',', '.')) * times * 1000) / 1000;
  if (Number.isSafeInteger(amount) && amount >= 1 && amount <= MOST[unit]) return { need: { amount, unit }, choice: said, refusal: '' };
  const most = `${grouped.format(MOST[unit] / times)}\u00a0${CHOICE_NAME[said].replace('(s)', 's')}`;
  return { need: null, choice: said, refusal: times > 1 ? `Au plus ${most}, au gramme ou au millilitre près.` : `Un nombre entier, de 1 à ${most}.` };
}

/** A quantity as its fields show it: in the unit the visitor typed it in when it still fits, otherwise in kilograms or litres
 * from a thousand. @param {Need | undefined} need @param {Choice} [typed] @returns {{amount: string, choice: Choice}} */
export function needFields(need, typed) {
  if (!need) return { amount: '', choice: typed ?? 'pack' };
  const choice = typed && STORED[typed].unit === need.unit ? typed : need.unit === 'g' && need.amount >= 1000 ? 'kg' : need.unit === 'ml' && need.amount >= 1000 ? 'l' : need.unit;
  return { amount: plain.format(need.amount / STORED[choice].times), choice };
}
