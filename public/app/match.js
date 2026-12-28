// @ts-check
/* Which of the products that the stores show are what an article of the list names. A shop answers a search with much that is
 * not asked for: butter and cheese for « œufs ». Only names are read here, with what Open Food Facts says of the kind of a
 * product when it knows it. A doubt ends in no proposal: no price rather than a doubtful price. Nothing here asks a shop for
 * anything. No DOM and no storage here, so it can be tested on its own. */
import { byProduct, byUnitPrice } from './by-product.js';
import { eanOf } from './off.js';
import { unitPrice } from './quantity.js';
import { addReference, observe } from './selection.js';
import { normalize } from './text.js';

/** @typedef {import('./by-product.js').Product} Product */
/** @typedef {import('./by-product.js').Sale} Sale */
/** @typedef {import('./selection.js').Shown} Shown */
/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./quantity.js').Unit} Unit */
/** What is known of a barcode: nothing yet (undefined), or the answer of the index.
 * @typedef {(ean: string) => import('./off.js').Answer | undefined} Facts */
/** A word of a name. `fold` is what it is compared by; `own` keeps its accents, so that « pâté » is not « pâtes » when both
 * were written with theirs; `many` says that it was a plural. A sign that cuts the name (a comma, a bracket, a dash) is there
 * too, with nothing to compare. @typedef {{fold: string, own: string, many: boolean}} Word */

/** The families of Open Food Facts that are too wide to tell a kind: each holds more than one product in twenty of those sold in
 * France, or says how a food is kept or made rather than what it is. A shortcrust pastry and spaghetti are both « cereals and
 * their products ». */
const WIDE = new Set(['plant-based-foods-and-beverages', 'plant-based-foods', 'snacks', 'sweet-snacks', 'meats-and-their-products', 'beverages',
  'meats', 'dairies', 'fruits-and-vegetables-based-foods', 'beverages-and-beverages-preparations', 'cereals-and-potatoes', 'fermented-foods',
  'fermented-milk-products', 'meals', 'spreads', 'prepared-meats', 'biscuits-and-cakes', 'condiments', 'desserts', 'cereals-and-their-products',
  'breakfasts', 'fruit-based-foods-and-beverages', 'vegetable-based-foods-and-beverages', 'fruit-based-foods', 'fruits-based-foods',
  'vegetables-based-foods', 'plant-based-beverages', 'seafood', 'fishes-and-their-products', 'fish-and-meat-and-eggs', 'farming-products',
  'groceries', 'fats', 'sweeteners', 'frozen-foods', 'fresh-foods', 'canned-foods', 'dried-products', 'pasteurised-products',
  'frozen-plant-based-foods', 'canned-plant-based-foods', 'dried-plant-based-foods', 'dried-products-to-be-rehydrated', 'unsweetened-beverages',
  'sweetened-beverages', 'artisan-products', 'festive-foods', 'vegan-products', 'vegetarian-products', 'specific-products',
  'products-for-specific-diets', 'products-without-gluten', 'non-food-products', 'open-beauty-facts', 'incorrect-product-type',
  'non-open-products-facts']);
/** How many evident products must have a record before the records set any of them aside. */
const ENOUGH = 3;

/** A name cut into words and signs, without its numbers and its amounts. @param {string} text @returns {Word[]} */
function wordsOf(text) {
  const lower = text.normalize('NFC').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae');
  /** @type {Word[]} */
  const words = [];
  for (const { 0: part, index } of lower.matchAll(/\d+(?:[.,]\d+)?|[\p{L}\p{N}]+|[,;:(/+&|]|\s[-–—]\s/gu)) {
    if (!/[\p{L}\p{N}]/u.test(part)) { words.push({ fold: '', own: part.trim(), many: false }); continue; }
    // « 6 », « x12 », « 500g », « 1,5 » and the unit that follows a number.
    if (/^x?\d+(?:[.,]\d+)?(?:x|k?g|gr|[cmd]?l)?$/.test(part)) continue;
    if (/^(?:x|k?g|gr|[cmd]?l)$/.test(part) && /\d\s*$/.test(lower.slice(0, index))) continue;
    // Simple plurals: « œufs », « gâteaux ». The same is done to what is looked for, so that a word cut too short still is itself.
    const own = part.length > 3 ? part.replace(/[sx]$/, '') : part;
    words.push({ fold: normalize(own), own, many: own !== part });
  }
  return words;
}

/** Words as they are once a name is cut, to find them in it. @param {readonly string[]} words */
const cut = words => new Set(words.flatMap(word => wordsOf(word).map(({ fold }) => fold)));

/** Where a name stops saying what the product is, and starts saying what is in it, what it tastes like or what it is for:
 * « chocolat au lait », « biscuits goût beurre », « sauce pour pâtes ». */
const AFTER = cut(['a', 'au', 'aux', 'avec', 'sans', 'et', 'ou', 'en', 'sur', 'dans', 'pour', 'gout', 'saveur', 'parfum', 'arome', 'facon', 'style',
  'type', 'sauce', 'aromatise', 'parfume', 'fourre', 'enrobe', 'nappe', 'garni', 'farci', 'infuse']);
// A sign cuts a name as these words do.
AFTER.add('');
/** What makes a mix of what comes before it: « poulet & riz », « lentilles et épeautre », « saumon, riz, légumes ». */
const AND = new Set(['et', 'ou', ',', '&', '+', '/']);
/** Words that tie the others together, and count for nothing. */
const SMALL = cut(['de', 'd', 'du', 'des', 'le', 'la', 'les', 'l', 'un', 'une']);
/** What may come before the thing in a name without changing what it is: how it is packed or counted, and a few words of praise.
 * Not « petit »: a « petit beurre » is no butter. */
const BEFORE = cut(['lot', 'pack', 'boite', 'sachet', 'sac', 'paquet', 'bouteille', 'brique', 'briquette', 'pot', 'barquette', 'bocal', 'bocaux',
  'bidon', 'canette', 'tube', 'etui', 'carton', 'flacon', 'gourde', 'plaquette', 'tablette', 'filet', 'capsule', 'dosette', 'tranche', 'rouleau',
  'douzaine', 'assortiment', 'plateau', 'coffret', 'format', 'recharge', 'pur', 'veritable', 'vrai', 'gros', 'grand', 'bon', 'nouveau', 'nouvelle',
  'mini', 'maxi', 'bio', 'mon', 'ma', 'mes', 'notre', 'nos']);

/** @param {Word} a @param {Word} b */
const same = (a, b) => a.fold === b.fold && (a.own === b.own || a.own === a.fold || b.own === b.fold);

/** The words that count in what the visitor wrote. @param {string} text @returns {Word[]} */
const asked = text => wordsOf(text).filter(word => word.fold && !SMALL.has(word.fold));

/** A name without its brand, wherever it stands in it. @param {Word[]} name @param {string} brand @returns {Word[]} */
function withoutBrand(name, brand) {
  for (const one of brand.split(/[,;]/)) {
    const words = wordsOf(one).filter(word => word.fold);
    if (!words.length) continue;
    const at = name.findIndex((_, from) => words.every((word, i) => name[from + i]?.fold === word.fold));
    if (at >= 0) return [...name.slice(0, at), ...name.slice(at + words.length)];
  }
  return name;
}

/** How surely a name says the words asked for: 4 when it begins with them, 3 when it does with one of them in the singular
 * where a plural was asked (« pâte à tartiner » for « pâtes », « œuf au plat » for « œufs »), 2 when they are all in its head,
 * before anything that tells what it holds or tastes like, 1 when they are all in it somewhere, 0 otherwise. `tied` says that
 * « de » follows them: they may be the first half of another name (« pommes de terre », « lait de coco »). `next` is the word
 * that follows them, if any.
 * @param {readonly Word[]} name @param {readonly Word[]} wanted @returns {Found} */
function sureness(name, wanted) {
  let from = 0;
  while (from < name.length && (!name[from]?.fold || BEFORE.has(name[from]?.fold ?? '') || SMALL.has(name[from]?.fold ?? ''))) from++;
  // The first word is the thing, whatever it is: a « sauce tomate » is a sauce.
  const rest = name.slice(from), end = rest.findIndex((word, at) => at > 0 && AFTER.has(word.fold));
  const whole = name.filter(word => word.fold), plain = rest.slice(0, end < 0 ? rest.length : end).filter(word => !SMALL.has(word.fold));
  /** @param {readonly Word[]} words @param {boolean} [number] Whether a plural that was asked must be one. */
  const all = (words, number) => wanted.every(word => words.some(other => same(word, other) && (!number || !word.many || other.many)));
  const first = plain.slice(0, wanted.length), last = first.at(-1), after = last ? rest.slice(rest.indexOf(last) + 1) : [], [then] = after;
  if (!all(first) || (then && AND.has(then.fold || then.own))) return { sure: all(plain) ? 2 : all(whole) ? 1 : 0, tied: false, next: '' };
  return { sure: all(first, true) ? 4 : 3, tied: /^d(?:e|u|es)?$/.test(then?.fold ?? ''),
    next: after.find(word => !SMALL.has(word.fold) && !AFTER.has(word.fold))?.fold ?? '' };
}

/** @param {Pick<import('./products.js').Offer, 'name' | 'brand'>} offer @param {readonly Word[][]} alternatives */
function offerSureness(offer, alternatives) {
  const name = withoutBrand(wordsOf(offer.name), offer.brand), brand = wordsOf(offer.brand.split(/[,;]/)[0] ?? '').filter(word => word.fold);
  const [first] = brand;
  return alternatives.map(wanted => {
    const found = sureness(name, wanted);
    // A brand may be what the visitor wrote, when its first word is: what is asked besides it is then looked for in the name.
    if (found.sure || !first || !wanted.some(word => same(word, first))) return found;
    const others = wanted.filter(word => !brand.some(other => same(word, other)));
    return others.length ? sureness(name, others) : { sure: 4, tied: false, next: '' };
  }).reduce(surest, NOT);
}

/** @typedef {{sure: number, tied: boolean, next: string}} Found */
/** @type {Found} */
const NOT = { sure: 0, tied: false, next: '' };
/** @param {Found} a @param {Found} b */
const surest = (a, b) => (b.sure - a.sure || Number(a.tied) - Number(b.tied)) > 0 ? b : a;

/** The kinds a record tells, without the families that are too wide to tell one.
 * @param {import('./off.js').Answer | undefined} answer */
function kinds(answer) {
  return typeof answer === 'object' ? answer.categories.flatMap(tag => (tag.startsWith('en:') && !WIDE.has(tag.slice(3)) ? [tag] : [])) : [];
}

/**
 * @param {Pick<import('./items.js').Item, 'name' | 'words'>} item @param {readonly Shown[]} shown @param {Facts} [facts]
 * @returns {{main: Product[], more: Product[], away: Product[], unit: Unit | null, sure: boolean, apart: number, together: number}}
 */
function sort(item, shown, facts) {
  const alternatives = [item.name, ...item.words].map(asked).filter(words => words.length);
  const { shared, alone } = byProduct(shown), products = [...shared, ...alone.flatMap(group => group.products)];
  // Two stores may name one product in two ways: the clearest of them tells.
  const found = products.map(product => ({ product, ...product.sales.map(({ offer }) => offerSureness(offer, alternatives)).reduce(surest, NOT) }));
  const best = Math.max(2, ...found.map(({ sure }) => sure)), evident = found.filter(({ sure }) => sure === best);
  // A record never makes a product evident. It sets one aside when it tells a kind that most of the others do not have: of
  // those whose name is not tied to another word, when enough of them have a record, otherwise of them all.
  const read = evident.map(one => ({ ...one, tags: new Set(facts ? kinds(facts(eanOf(one.product))) : []) }));
  const known = read.filter(({ tags }) => tags.size);
  const free = known.filter(({ tied }) => !tied), like = free.length >= ENOUGH ? free : known;
  const other = new Set(like.length < ENOUGH ? [] : known.filter(one => {
    const others = like.filter(other => other !== one);
    return others.filter(other => [...other.tags].some(tag => one.tags.has(tag))).length * 2 < others.length;
  }));
  // What has no record goes with those of the same name that have one, when they are all of another kind: « lait d’amande ».
  /** @param {string} next */
  const alike = next => { const twins = known.filter(one => one.next === next); return twins.length > 0 && twins.every(twin => other.has(twin)); };
  const apart = new Set(read.filter(one => (one.tags.size ? other.has(one) : !!one.next && alike(one.next))).map(({ product }) => product));
  const { products: main, units: [unit = null] } = byUnitPrice(evident.map(({ product }) => product).filter(product => !apart.has(product)));
  return { main, more: found.filter(({ product, sure }) => sure > 0 && (sure < best || apart.has(product))).map(({ product }) => product),
    away: found.filter(({ sure }) => !sure).map(({ product }) => product), unit, sure: best > 2,
    apart: like.filter(one => other.has(one)).length, together: like.filter(one => !other.has(one)).length };
}

/**
 * The products that the stores show for an article, by how surely their name says it. `main`: the evident ones, whose name begins
 * with the name of the article or with one of its other words, cheapest first for a kilogram, a litre or a piece (`unit` is the
 * one that most of them are priced by). `more`: those that name it less surely, after « au », « goût », « pour »…, behind another
 * word, or of another kind than most according to the records. `away`: those that do not name it.
 * @param {Pick<import('./items.js').Item, 'name' | 'words'>} item @param {readonly Shown[]} shown One entry for each store.
 * @param {Facts} [facts] @returns {{main: Product[], more: Product[], away: Product[], unit: Unit | null}}
 */
export function sorted(item, shown, facts) {
  const { main, more, away, unit } = sort(item, shown, facts);
  return { main, more, away, unit };
}

/** What a sale asks for one unit, when it is on sale and says so in that unit. @param {Sale} sale @param {Unit} unit */
function worth({ offer }, unit) {
  const by = offer.available && offer.price !== null ? unitPrice(offer.unit_price_label) : null;
  return by?.unit === unit ? by.price / by.per : null;
}

/**
 * What the site proposes for an article: in each store, the evident product that costs the least for a kilogram, a litre or a
 * piece, all by the same unit, among those on sale. They come as references, each with the prices of all the stores that show it.
 * A product without such a price is only proposed when no evident product has one and it is the only evident one of its store.
 * `doubt`: nothing is evident enough, and nothing is proposed. No name begins with what is asked, the records tell more of the
 * products they compare apart than together, or a store has several products that cannot be compared. `count` is how many products
 * are evident.
 * @param {Pick<import('./items.js').Item, 'name' | 'words'>} item @param {readonly Shown[]} shown @param {Facts} [facts]
 * @param {number} [now] @returns {{references: Reference[], doubt: boolean, count: number}}
 */
export function proposal(item, shown, facts, now = Date.now()) {
  const { main, unit, sure, apart, together } = sort(item, shown, facts), count = main.length;
  if (!count || !sure || apart > together) return { references: [], doubt: true, count };
  /** @type {readonly Reference[]} */
  let references = [];
  let unsettled = false;
  for (const { store } of shown) {
    const here = main.flatMap(product => product.sales.filter(sale => sale.store === store).slice(-1));
    /** @type {Sale | undefined} */
    let low;
    if (unit) {
      const each = here.flatMap(sale => { const by = worth(sale, unit); return by === null ? [] : [{ sale, by }]; });
      low = each.sort((a, b) => a.by - b.by || (a.sale.offer.price ?? 0) - (b.sale.offer.price ?? 0))[0]?.sale;
    } else if (here.length === 1) [low] = here.filter(({ offer }) => offer.available && offer.price !== null);
    else unsettled ||= here.some(({ offer }) => offer.available);
    if (low) references = addReference(references, store.brand, low.offer);
  }
  for (const { store, result } of shown) references = observe(references, store, result, now);
  return { references: [...references], doubt: !references.length && unsettled, count };
}
