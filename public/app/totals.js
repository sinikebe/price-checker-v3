// @ts-check
/* What the whole list costs in each chosen store, with the prices already read while searching. An article that
 * cannot be counted there is named: never zero, never an estimate. No DOM and no storage here, so it can be tested
 * on its own. */
import { contentOf, packagesFor, unitPrice } from './quantity.js';
import { areaOf, storeId } from './stores.js';

/** What is counted: a line of the list, with the quantity wanted, when the visitor said one, and the products that suit it. An
 * item of the list is one. @typedef {{id: string, name: string, need?: import('./quantity.js').Need, references: readonly Reference[]}} Article */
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
 * Without a quantity, or for a number of packages, it is the one that costs the least for a kilogram, a litre or a piece when all
 * those on sale there compare, otherwise the cheapest package.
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

/** What a store asks for a kilogram, a litre or a piece of each of these products, when it says so of all of them and in one
 * unit: only then do they compare. @param {readonly Line[]} lines @returns {Map<Line, number> | null} */
function perUnit(lines) {
  /** @type {Map<Line, number>} */
  const worth = new Map();
  let unit = '';
  for (const line of lines) {
    const by = unitPrice(line.seen.unit);
    if (!by || (unit && by.unit !== unit)) return null;
    unit = by.unit;
    worth.set(line, by.price / by.per);
  }
  return worth;
}

/**
 * What one article costs in each store that has a price for it, or why it cannot be said.
 * @param {Article} article @param {ReadonlyMap<string, Store>} stores By identity. A price of any other store is left alone.
 */
function pricesOf(article, stores) {
  const { need } = article, wanted = need && need.unit !== 'pack' ? { amount: need.amount, unit: need.unit } : null, count = need?.unit === 'pack' ? need.amount : 1;
  /** @type {Map<string, Line | Missing>} */
  const found = new Map();
  /** Packages that are not compared by what is paid alone. @type {Map<string, Line[]>} */
  const packages = new Map();
  for (const reference of article.references) {
    /** Read once for all the stores. @type {Content | null} */
    let content = null;
    for (const seen of reference.prices) {
      const store = stores.get(seen.store);
      if (!store) continue;
      /** @type {Line | Missing} */
      let now;
      // A retailer may name all its delivery areas alike: the price of one says nothing of another.
      if (seen.area !== areaOf(store)) now = { article, why: 'area', seen };
      else if (seen.price === null) now = { article, why: 'unavailable', seen };
      else if (!wanted) {
        now = { article, reference, seen, content: null, count, cents: count * Math.round(seen.price * 100) };
        packages.set(seen.store, [...packages.get(seen.store) ?? [], now]);
      } else {
        content ??= contentOf(reference, wanted.unit);
        const bought = packagesFor(wanted, content, seen);
        now = bought ? { article, reference, seen, content, count: bought.count, cents: bought.cents } : { article, why: content.other ? 'unit' : 'content', seen };
      }
      if (better(now, found.get(seen.store))) found.set(seen.store, now);
    }
  }
  // The largest package is not the dearest product: what a kilogram costs tells, when every product says it.
  for (const [store, lines] of packages) {
    const worth = lines.length > 1 ? perUnit(lines) : null;
    if (!worth) continue;
    const [first] = [...lines].sort((a, b) => (worth.get(a) ?? 0) - (worth.get(b) ?? 0) || a.cents - b.cents || Date.parse(b.seen.at) - Date.parse(a.seen.at));
    if (first) found.set(store, first);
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
