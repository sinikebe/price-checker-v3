// @ts-check
/* What the whole list costs in each chosen store, with the prices already read while searching. An article that
 * cannot be counted there is named: never zero, never an estimate. No DOM and no storage here, so it can be tested
 * on its own. */
import { UNITS, contentOf, packagesFor } from './quantity.js';
import { areaOf, storeId } from './stores.js';

/** What is counted: a line of the list, with the quantity wanted, when the visitor said one, and the products that suit it. An
 * item of the list is one. @typedef {{id: string, name: string, need?: import('./quantity.js').Need, rules?: import('./rules.js').Rules,
 * references: readonly Reference[]}} Article */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./quantity.js').Content} Content */
/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./selection.js').SeenPrice} SeenPrice */

/** Why an article is not counted in a store. When its references have several reasons, the last of these tells the
 * most: `area` is a price read for another delivery area, `unit` a reference sold in another unit than the quantity
 * wanted, `content` one whose content the visitor can say. */
const WHY = /** @type {const} */ (['unseen', 'area', 'unavailable', 'unit', 'content']);
/** @typedef {typeof WHY[number]} Why */

/** What is bought for an article in one store: `count` packages of one of its products, that cost `cents` together. For a
 * weight, a volume or a number of pieces, it is the product that costs the least to pay, and `content` is what one package holds.
 * Without a quantity, or for a number of packages, the stores have to be compared for as much: a small package is not a cheaper
 * one. The product that costs the least for a kilogram, a litre or a piece, whatever the store, is the package that is meant
 * (`meantBy`), and each store is counted for as much, with what costs the least there. Where that cannot be said, it is the cheapest
 * package of each store.
 * @typedef {{article: Article, reference: Reference, seen: SeenPrice, content: Content | null, count: number, cents: number}} Line */
/** An article that is not counted, and what was seen of it there, if anything.
 * @typedef {{article: Article, why: Why, seen: SeenPrice | null}} Missing */
/** `cents` is the sum of the lines. `about` says that one of them rests on a content the packaging only gives as about
 * right, `catalogue` that the mode of one was not confirmed. `oldest` is when the oldest of their prices was read,
 * empty without any.
 * @typedef {{store: Store, lines: Line[], missing: Missing[], cents: number, about: boolean, oldest: string, catalogue: boolean}} Total */

/** Whether what was just found replaces what was found before in the same store: a price before any reason, then the
 * lowest cost and, at the same cost, the price read last. A reason is as old as the oldest price behind it, like a total.
 * @param {Line | Missing} now @param {Line | Missing | undefined} before */
export function better(now, before) {
  if (!before) return true;
  const later = Date.parse(now.seen?.at ?? '') - Date.parse(before.seen?.at ?? '');
  if ('why' in now) return 'why' in before && (WHY.indexOf(now.why) - WHY.indexOf(before.why) || -later) > 0;
  return 'why' in before || (before.cents - now.cents || later) > 0;
}

/** A price that counts: one of a chosen store, for its delivery area, of a product on sale. @typedef {{reference: Reference, seen: SeenPrice}} Offer */

/** Two packages hold as much when they differ by a tenth at most: 450 g stand for 470 g, not 700 g for a kilogram. */
const AS_MUCH = 0.1;
/** A package this many times larger than the usual one is not what is meant: nobody who writes « riz » asks for a sack. The usual
 * one is in the middle of the sizes, and the larger of two: a can does not make a sack of a bottle. */
const BULK = 3;

/**
 * The package that is meant when no quantity is given: of all those on sale in the chosen stores, the one that costs the least for
 * what it holds, sacks aside. Null when one of the stores has no product whose content is known in the same unit: nothing is
 * compared then. `milli` is what it holds, `holds` what each package does; `guessed` are those that only the price for a kilogram tells.
 * @param {readonly Offer[]} offers @returns {{milli: number, holds: (offer: Offer) => number, contents: Map<Reference, Content>, guessed: Set<Reference>} | null}
 */
function meantBy(offers) {
  const stores = new Set(offers.map(({ seen }) => seen.store));
  for (const unit of UNITS) {
    /** @type {Map<Reference, Content>} */
    const contents = new Map();
    /** @type {Set<Reference>} */
    const guessed = new Set();
    for (const { reference } of offers) if (!contents.has(reference)) {
      const content = contentOf(reference, unit);
      if (content.milli === null) guessed.add(reference);
      // The packages counted are whole and their price is certain: nothing is « about » here.
      contents.set(reference, { ...content, milli: content.milli ?? content.estimate, about: false });
    }
    /** @param {Offer} offer What the package holds, 0 when it is not known. */
    const holds = ({ reference, seen }) => { const content = contents.get(reference); return content?.milli && !content.disputed.has(seen.store) ? content.milli : 0; };
    const sure = offers.filter(holds);
    if (!sure.length || new Set(sure.map(({ seen }) => seen.store)).size < stores.size) continue;
    const sizes = [...new Set(sure.map(({ reference }) => reference))].map(reference => contents.get(reference)?.milli ?? 0).sort((a, b) => a - b), usual = sizes[Math.floor(sizes.length / 2)];
    const worth = (/** @type {Offer} */ offer) => (offer.seen.price ?? 0) / holds(offer);
    // At the same price for a kilogram, the smaller package: nobody asked for much.
    const [best] = sure.filter(offer => holds(offer) <= BULK * usual).sort((a, b) => worth(a) - worth(b) || holds(a) - holds(b));
    return { milli: holds(best), holds, contents, guessed };
  }
  return null;
}

/**
 * What one article costs in each store that has a price for it, or why it cannot be said.
 * @param {Article} article @param {ReadonlyMap<string, Store>} stores By identity. A price of any other store is left alone.
 */
function pricesOf(article, stores) {
  const { need } = article, wanted = need && need.unit !== 'pack' ? { amount: need.amount, unit: need.unit } : null, packs = need?.unit === 'pack' ? need.amount : 1;
  /** @type {Map<string, Line | Missing>} */
  const found = new Map();
  /** @type {Offer[]} */
  const offers = [];
  /** @param {Line | Missing} now @param {SeenPrice} seen */
  const keep = (now, seen) => { if (better(now, found.get(seen.store))) found.set(seen.store, now); };
  for (const reference of article.references) {
    /** Read once for all the stores. @type {Content | null} */
    let content = null;
    for (const seen of reference.prices) {
      const store = stores.get(seen.store);
      if (!store) continue;
      // A retailer may name all its delivery areas alike: the price of one says nothing of another.
      if (seen.area !== areaOf(store)) keep({ article, why: 'area', seen }, seen);
      else if (seen.price === null) keep({ article, why: 'unavailable', seen }, seen);
      else if (!wanted) offers.push({ reference, seen });
      else {
        content ??= contentOf(reference, wanted.unit);
        const bought = packagesFor(wanted, content, seen);
        keep(bought ? { article, reference, seen, content, count: bought.count, cents: bought.cents } : { article, why: content.other ? 'unit' : 'content', seen }, seen);
      }
    }
  }
  // Who asked for the lowest price first means the package that costs the least, whatever it holds.
  const meant = article.rules?.sort?.[0] === 'price' ? null : meantBy(offers);
  for (const offer of offers) {
    const { reference, seen } = offer, cents = Math.round((seen.price ?? 0) * 100), holds = meant?.holds(offer) ?? 0;
    if (!meant) keep({ article, reference, seen, content: null, count: packs, cents: packs * cents }, seen);
    else if (holds) {
      const count = Math.max(1, Math.ceil(packs * meant.milli / holds - AS_MUCH));
      keep({ article, reference, seen, content: meant.guessed.has(reference) ? null : meant.contents.get(reference) ?? null, count, cents: count * cents }, seen);
    }
  }
  return found;
}

/** Whether nothing of the list was ever seen in this store. @param {Total} total */
export function unseen(total) {
  return !total.lines.length && total.missing.every(({ why }) => why === 'unseen');
}

/** What the list costs in each of these stores: those with the most articles first, whatever they cost, then the
 * cheapest, and last those where nothing was seen.
 * @param {readonly Article[]} basket @param {readonly Store[]} stores @returns {Total[]} */
export function basketTotals(basket, stores) {
  /** @type {Map<string, Total>} */
  const totals = new Map(stores.map(store => [storeId(store), { store, lines: [], missing: [], cents: 0, about: false, oldest: '', catalogue: false }]));
  const byId = new Map(stores.map(store => [storeId(store), store]));
  for (const article of basket) {
    const found = pricesOf(article, byId);
    for (const [id, total] of totals) {
      const line = found.get(id) ?? { article, why: 'unseen', seen: null };
      if ('why' in line) { total.missing.push(line); continue; }
      const { at, catalogue } = line.seen;
      total.lines.push(line);
      total.cents += line.cents;
      total.about ||= !!line.content?.about;
      total.catalogue ||= catalogue;
      if (!total.oldest || Date.parse(at) < Date.parse(total.oldest)) total.oldest = at;
    }
  }
  return [...totals.values()].sort((a, b) => b.lines.length - a.lines.length || Number(unseen(a)) - Number(unseen(b)) ||
    a.cents - b.cents || a.store.name.localeCompare(b.store.name, 'fr'));
}

/** How much of the list a total stands for. @param {Total} total */
export function coverageLabel({ lines, missing }) {
  return `${lines.length} ${lines.length > 1 ? 'articles' : 'article'} sur ${lines.length + missing.length}`;
}
