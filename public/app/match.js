// @ts-check
/* Which of the products that the stores show are what an article of the list names. A shop answers a search with much that is
 * not asked for: butter and cheese for « œufs ». Only names are read here, with what Open Food Facts says of the kind of a
 * product when it knows it. A doubt ends in no proposal: no price rather than a doubtful price. Nothing here asks a shop for
 * anything. No DOM and no storage here, so it can be tested on its own. */
import { byProduct, byUnitPrice } from './by-product.js';
import { eanOf } from './off.js';
import { unitPrice } from './quantity.js';
import { addReference, observe, superseded } from './selection.js';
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

/** A name cut into words and signs, without its amounts, and without its numbers unless they are what is looked for (« 1664 »).
 * @param {string} text @param {boolean} [digits] @returns {Word[]} */
function wordsOf(text, digits) {
  const lower = text.normalize('NFC').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae');
  /** @type {Word[]} */
  const words = [];
  for (const { 0: part, index } of lower.matchAll(/\d+(?:[.,]\d+)?|[\p{L}\p{N}]+|[,;:(/+&|]|\s[-–—]\s/gu)) {
    if (!/[\p{L}\p{N}]/u.test(part)) { words.push({ fold: '', own: part.trim(), many: false }); continue; }
    if (digits && /^\d+$/.test(part)) { words.push({ fold: part, own: part, many: false }); continue; }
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

/** Complements that do not change the thing: where it comes from or who made it. « Œufs de poules », « lait de vache », « beurre
 * de la ferme » are eggs, milk and butter; « lait de coco » and « pommes de terre » are something else. */
const SAME = cut(['poule', 'vache', 'ferme', 'fermier', 'campagne', 'france', 'pays', 'region', 'terroir', 'montagne', 'saison', 'tradition', 'table',
  'nos', 'notre', 'chez']);
/** Words that send a product to another aisle than food, or to the sweets: « sel régénérant lave-vaisselle », « lait corps »,
 * « huile moteur », « œufs en chocolat ». They only count when the visitor did not write them. */
const ELSEWHERE = cut(['lave', 'vaisselle', 'linge', 'moteur', 'toilette', 'corps', 'cheveux', 'visage', 'douche', 'bain', 'solaire', 'massage',
  'demaquillant', 'nettoyant', 'chien', 'chat', 'animaux', 'jouet', 'bougie', 'chocolat', 'surprise', 'bonbon']);
/** Words that make another food of the one they follow, whatever its record says: « pommes noisettes », « crème dessert », « lait
 * d’amande ». They only count right after an article of one word, when the visitor did not write them: « pâte à tartiner noisettes »
 * is what it says. */
const TURNS = cut(['noisette', 'frite', 'dauphine', 'duchesse', 'rissolée', 'dessert', 'glacé', 'glacée', 'amande', 'cacahuète', 'avoine', 'soja', 'coco',
  'farci', 'cuisiné', 'curry']);

/** @param {Word} a @param {Word} b */
const same = (a, b) => a.fold === b.fold && (a.own === b.own || a.own === a.fold || b.own === b.fold);

/** What the visitor wrote, as it is looked for. `words` are those that count. `whole` is there when a connecting word stands
 * between them (« sucre en poudre », « pâte à tartiner »): a name that begins with the very same words is evident too. `digits`
 * says that only numbers were written: they are then read in the names as well.
 * @typedef {{words: Word[], whole: Word[] | null, digits: boolean}} Asked */
/** @param {string} text @returns {Asked} */
function asked(text) {
  /** @param {boolean} digits */
  const read = digits => wordsOf(text, digits).filter(word => word.fold && !SMALL.has(word.fold));
  const plain = read(false), all = plain.length ? plain : read(true);
  // A first word is the thing, whatever it is: « sauce tomate », « sans gluten ».
  const words = all.filter((word, at) => !at || !AFTER.has(word.fold));
  return { words, whole: words.length < all.length ? all : null, digits: !plain.length && all.length > 0 };
}

/** A name without its brand, wherever it stands in it. @param {Word[]} name @param {readonly Word[]} brand @returns {Word[]} */
function withoutBrand(name, brand) {
  const at = brand.length ? name.findIndex((_, from) => brand.every((word, i) => name[from + i]?.fold === word.fold)) : -1;
  return at < 0 ? name : [...name.slice(0, at), ...name.slice(at + brand.length)];
}

/** How surely a name says the words asked for: 4 when it begins with them, 3 when it does with one of them in the singular
 * where a plural was asked (« pâte à tartiner » for « pâtes », « œuf au plat » for « œufs »), 2 when they are all in its head,
 * before anything that tells what it holds or tastes like, 1 when they are all in it somewhere, 0 otherwise. A name begins with
 * them too when it begins with the first one and has the others in its head (« Lait UHT demi-écrémé » for « lait demi-écrémé »).
 * `tied` says that « de » follows them: they may be the first half of another name (« pommes de terre », « lait de coco »).
 * `next` is the word that follows them, if any.
 * @param {readonly Word[]} name @param {Asked} asked @returns {Found} */
function sureness(name, { words: wanted, whole }) {
  let from = 0;
  while (from < name.length && (!name[from]?.fold || BEFORE.has(name[from]?.fold ?? '') || SMALL.has(name[from]?.fold ?? ''))) from++;
  // The first word is the thing, whatever it is: a « sauce tomate » is a sauce.
  const rest = name.slice(from), end = rest.findIndex((word, at) => at > 0 && AFTER.has(word.fold));
  const told = rest.filter(word => !SMALL.has(word.fold));
  const all = name.filter(word => word.fold), plain = rest.slice(0, end < 0 ? rest.length : end).filter(word => !SMALL.has(word.fold));
  /** @param {readonly Word[]} words @param {boolean} [number] Whether a plural that was asked must be one. */
  const has = (words, number) => wanted.every(word => words.some(other => same(word, other) && (!number || !word.many || other.many)));
  const first = plain.slice(0, wanted.length);
  /** The words it begins with, when it does, and whether their number is the one asked. @type {[readonly Word[], boolean] | null} */
  const begins = whole?.every((word, at) => told[at] && same(word, told[at]))
    ? [told.slice(0, whole.length), whole.every((word, at) => !word.many || told[at]?.many)]
    : has(first) ? [first, has(first, true)]
      : wanted[0] && plain[0] && same(wanted[0], plain[0]) && has(plain) ? [plain.slice(0, 1), has(plain, true)] : null;
  const last = begins?.[0].at(-1), after = last ? rest.slice(rest.indexOf(last) + 1) : [], [then] = after;
  if (!begins || (then && AND.has(then.fold || then.own))) return { ...NOT, sure: has(plain) ? 2 : has(all) ? 1 : 0 };
  return { ...NOT, sure: begins[1] ? 4 : 3, tied: /^d(?:e|u|es)?$/.test(then?.fold ?? ''), turned: !!then?.fold && AFTER.has(then.fold),
    loose: wanted.some(word => word.own !== word.fold && !plain.some(other => other.own === word.own)),
    next: after.find(word => !SMALL.has(word.fold) && !AFTER.has(word.fold))?.fold ?? '' };
}

/** `said` is the name as it is compared. `turned` says that it goes on with what the thing is made into or served with (« riz au
 * lait », « lait en poudre »), `loose` that it only has the word asked without the accents it was asked with (« The Market »
 * for « thé »), `elsewhere` that a word of it belongs to another aisle.
 * @typedef {{sure: number, tied: boolean, next: string, turned: boolean, loose: boolean, elsewhere: boolean, said: string}} Found */
/** @type {Found} */
const NOT = { sure: 0, tied: false, next: '', turned: false, loose: false, elsewhere: false, said: '' };
/** The clearest of two, by a rule that leaves nothing to their order. @param {Found} a @param {Found} b */
function surest(a, b) {
  const clearer = b.sure - a.sure || Number(a.tied) - Number(b.tied) || Number(a.loose) - Number(b.loose) || Number(a.elsewhere) - Number(b.elsewhere)
    || Number(a.turned) - Number(b.turned) || Number(!!a.next) - Number(!!b.next);
  return clearer > 0 || (!clearer && `${b.next}|${b.said}` < `${a.next}|${a.said}`) ? b : a;
}

/** @param {Pick<import('./products.js').Offer, 'name' | 'brand'>} offer @param {readonly Asked[]} alternatives
 * @param {ReadonlySet<string>} written Every word that the visitor wrote. @returns {Found} */
function offerSureness(offer, alternatives, written) {
  const digits = alternatives.some(one => one.digits), brand = wordsOf(offer.brand.split(/[,;]/)[0] ?? '', digits).filter(word => word.fold);
  const others = offer.brand.split(/[,;]/).slice(1).map(one => wordsOf(one, digits).filter(word => word.fold)), [first] = brand;
  let name = wordsOf(offer.name, digits);
  // The first of its brands that the name holds is taken out of it.
  for (const one of [brand, ...others]) { const without = withoutBrand(name, one); if (without !== name) { name = without; break; } }
  const found = alternatives.map(one => {
    const found = sureness(name, one);
    // A brand may be what the visitor wrote, when its first word is: what is asked besides it is then looked for in the name.
    if (found.sure || !first || !one.words.some(word => same(word, first))) return found;
    const besides = one.words.filter(word => !brand.some(other => same(word, other)));
    return besides.length ? sureness(name, { ...one, words: besides, whole: null }) : { ...NOT, sure: 4 };
  }).reduce(surest, NOT);
  if (found.sure < 3) return found;
  return { ...found, said: name.map(word => word.fold).join(' '), elsewhere: name.some(word => ELSEWHERE.has(word.fold) && !written.has(word.fold)) };
}

/** The kinds a record tells, without the families that are too wide to tell one.
 * @param {import('./off.js').Answer | undefined} answer */
function kinds(answer) {
  return typeof answer === 'object' ? answer.categories.flatMap(tag => (tag.startsWith('en:') && !WIDE.has(tag.slice(3)) ? [tag] : [])) : [];
}

/**
 * @param {Pick<import('./items.js').Item, 'name' | 'words'>} item @param {readonly Shown[]} shown @param {Facts} [facts]
 * @returns {{main: Product[], more: Product[], away: Product[], unit: Unit | null, safe: Set<Product>, split: boolean}} `safe` are
 * the products that may be proposed; `split` says that the records tell more of the products they compare apart than together.
 */
function sort(item, shown, facts) {
  const alternatives = [item.name, ...item.words].map(asked).filter(({ words }) => words.length);
  const written = new Set(alternatives.flatMap(({ words, whole }) => (whole ?? words).map(word => word.fold)));
  const { shared, alone } = byProduct(shown), products = [...shared, ...alone.flatMap(group => group.products)];
  // Two stores may name one product in two ways: the clearest of them tells.
  const found = products.map(product => ({ product,
    ...product.sales.map(({ offer }) => offerSureness(offer, alternatives, written)).reduce(surest, NOT) }));
  const best = Math.max(2, ...found.map(({ sure }) => sure)), evident = found.filter(({ sure }) => sure === best);
  // A record never makes a product evident. It sets one aside when it tells a kind that most of the others do not have: of
  // those whose name is not tied to another word, when enough of them have a record, otherwise of them all.
  const read = evident.map(one => {
    const ean = eanOf(one.product), answer = facts ? (ean ? facts(ean) : 'unusable') : undefined;
    return { ...one, answer, tags: new Set(kinds(answer)) };
  });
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
  const kept = read.filter(({ product }) => !apart.has(product));
  // What may be proposed. A record that tells the kind of the others is enough. Without one, the name has to be an ordinary one:
  // nothing of another aisle in it, nothing that may make another thing of it (« de », « au », « en »…), and after the article no
  // word, or one that a product with such a record has too, or that enough other names have.
  const sure = kept.filter(one => one.tags.size && like.length >= ENOUGH);
  /** The names that have each word after the article: a store without barcodes shows under another number what another one shows.
   * @type {Map<string, Set<string>>} */
  const nexts = new Map();
  for (const { next, said } of kept) nexts.set(next, (nexts.get(next) ?? new Set()).add(said));
  /** @param {typeof kept[number]} one */
  const ordinary = one => !one.elsewhere && !one.turned && !one.loose && (one.tied ? SAME.has(one.next)
    : !one.next || sure.some(other => other.next === one.next) || (nexts.get(one.next)?.size ?? 0) >= ENOUGH);
  // Where the records tell the kind of enough products, one that they do not know is not ordinary.
  const unknown = sure.length >= ENOUGH;
  const plain = asked(item.name).words.length === 1;
  const safe = new Set(best < 4 ? [] : kept.filter(one => !(plain && TURNS.has(one.next) && !written.has(one.next)) && (sure.includes(one) || (!(unknown && one.answer === 'absent') && ordinary(one))))
    .map(({ product }) => product));
  const { products: main, units: [unit = null] } = byUnitPrice(kept.map(({ product }) => product));
  return { main, more: found.filter(({ product, sure }) => sure > 0 && (sure < best || apart.has(product))).map(({ product }) => product),
    away: found.filter(({ sure }) => !sure).map(({ product }) => product), unit, safe,
    split: like.filter(one => other.has(one)).length * 2 > like.length };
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
 * What the site proposes for an article: in each store, the product that costs the least for a kilogram, a litre or a piece, all
 * by the same unit, among those on sale that are evident and safe: no price rather than a doubtful price. They come as
 * references, each with the prices of all the stores that show it. A product without such a price is only proposed when no
 * evident product has one and it is the only evident one of its store. A store without a safe product has no proposal.
 * An article keeps one product of each number: of two that two stores of one retailer number alike, the one that costs the least; the other
 * store then proposes its next one.
 * `doubt`: nothing is proposed, and the visitor has to choose. No name begins with what is asked as it is asked, the records tell
 * more of the products they compare apart than together, no product is safe, or a store has several products that cannot be
 * compared. `count` is how many products are evident.
 * @param {Pick<import('./items.js').Item, 'name' | 'words'>} item @param {readonly Shown[]} shown @param {Facts} [facts]
 * @param {number} [now] @returns {{references: Reference[], doubt: boolean, count: number}}
 */
export function proposal(item, shown, facts, now = Date.now()) {
  const { main, unit, safe, split } = sort(item, shown, facts), count = main.length;
  if (!safe.size || split) return { references: [], doubt: true, count };
  /** `by` is null without a price to compare. @typedef {{sale: Sale, by: number | null, id: string, key: string}} Candidate */
  /** The one that costs the least for a unit, then to pay, then a fixed rule: the order of the stores never decides.
   * @param {Candidate} a @param {Candidate} b */
  const cheaper = (a, b) => (a.by ?? 0) - (b.by ?? 0) || (a.sale.offer.price ?? 0) - (b.sale.offer.price ?? 0) || (a.key < b.key ? -1 : Number(a.key > b.key));
  const gone = superseded(shown, now);
  let unsettled = false;
  const stores = shown.map(({ store }) => {
    const all = main.flatMap(product => product.sales.filter(sale => sale.store === store).slice(-1).map(sale => ({ sale, product })));
    /** @type {Candidate[]} */
    const here = all.filter(({ product, sale }) => safe.has(product) && sale.offer.available && sale.offer.price !== null
      && !gone.has(sale.offer))
      .map(({ product: { id, key }, sale }) => ({ sale, by: unit && worth(sale, unit), id, key }));
    if (unit) return here.filter(({ by }) => by !== null).sort(cheaper);
    if (all.length === 1) return here;
    unsettled ||= all.some(({ sale }) => sale.offer.available);
    return [];
  });
  // Of two products that two stores number alike, one goes, and its store proposes its next one.
  /** @type {Set<string>} */
  const out = new Set();
  /** @type {Candidate[]} */
  let lowest, before;
  do {
    before = out.size;
    lowest = stores.flatMap(here => here.find(({ key }) => !out.has(key)) ?? []);
    const inOrder = [...lowest].sort(cheaper);
    for (const { id, key } of lowest) {
      const first = inOrder.find(one => one.id === id)?.key;
      if (lowest.every(one => one.id !== id || one.key === first)) continue;
      if (!unit) unsettled = true;
      if (!unit || key !== first) out.add(key);
    }
  } while (out.size > before);
  /** @type {readonly Reference[]} */
  let references = [];
  for (const { sale } of lowest) references = addReference(references, sale.store.brand, sale.offer);
  for (const { store, result } of shown) references = observe(references, store, { ...result, items: result.items.filter(offer => !gone.has(offer)) }, now);
  return { references: [...references], doubt: !references.length && unsettled, count };
}
