// @ts-check
/* What the whole basket costs in each chosen store, with the prices already read while searching. An article that
 * cannot be counted there is named: never zero, never an estimate. No DOM and no storage here, so it can be tested
 * on its own. */
import { contentOf, packagesFor } from './quantity.js';
import { areaOf, storeId } from './stores.js';

/** @typedef {import('./basket.js').Article} Article */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./quantity.js').Content} Content */
/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./selection.js').SeenPrice} SeenPrice */

/** Why an article is not counted in a store. When its references have several reasons, the last of these tells the
 * most: `area` is a price read for another delivery area, `unit` a reference sold in another unit than the quantity
 * wanted, `content` one whose content the visitor can say. */
const WHY = /** @type {const} */ (['unseen', 'area', 'unavailable', 'unit', 'content']);
/** @typedef {typeof WHY[number]} Why */

/** What is bought for an article in one store: the cheapest of its references there. `content` is what one package
 * holds, for a quantity wanted. @typedef {{article: Article, reference: Reference, seen: SeenPrice, content: Content | null, cents: number}} Line */
/** `cents` is the sum of the lines. `oldest` is when the oldest of their prices was read, empty without any. `catalogue`
 * says that the mode of one of them was not confirmed.
 * @typedef {{store: Store, lines: Line[], missing: {article: Article, why: Why}[], cents: number, oldest: string, catalogue: boolean}} Total */

/** Whether what was just found replaces what was found before in the same store: a price before any reason, then the
 * lowest cost and, at the same cost, the price read last.
 * @param {Line | Why} now @param {Line | Why | undefined} before */
function better(now, before) {
  if (before === undefined) return true;
  if (typeof now === 'string') return typeof before === 'string' && WHY.indexOf(now) > WHY.indexOf(before);
  return typeof before === 'string' || now.cents < before.cents || (now.cents === before.cents && Date.parse(now.seen.at) > Date.parse(before.seen.at));
}

/**
 * What one article costs in each store that has a price for it, or why it cannot be said.
 * @param {Article} article @param {ReadonlyMap<string, Store>} stores By identity. A price of any other store is left alone.
 */
function pricesOf(article, stores) {
  const { need } = article;
  /** @type {Map<string, Line | Why>} */
  const found = new Map();
  for (const reference of article.references) {
    /** Read once for all the stores. @type {Content | null} */
    let content = null;
    for (const seen of reference.prices) {
      const store = stores.get(seen.store);
      if (!store) continue;
      /** @type {Line | Why} */
      let now;
      // A retailer may name all its delivery areas alike: the price of one says nothing of another.
      if (seen.area !== areaOf(store)) now = 'area';
      else if (seen.price === null) now = 'unavailable';
      else if (!need) now = { article, reference, seen, content, cents: Math.round(seen.price * 100) };
      else {
        content ??= contentOf(reference, need.unit);
        const bought = packagesFor(need, content, seen);
        now = bought ? { article, reference, seen, content, cents: bought.cents } : content.other ? 'unit' : 'content';
      }
      if (better(now, found.get(seen.store))) found.set(seen.store, now);
    }
  }
  return found;
}

/** Whether nothing of the basket was ever seen in this store. @param {Total} total */
export function unseen(total) {
  return !total.lines.length && total.missing.every(({ why }) => why === 'unseen');
}

/** What the basket costs in each of these stores: those with the most articles first, whatever they cost, then the
 * cheapest, and last those where nothing was seen.
 * @param {readonly Article[]} basket @param {readonly Store[]} stores @returns {Total[]} */
export function basketTotals(basket, stores) {
  /** @type {Map<string, Total>} */
  const totals = new Map(stores.map(store => [storeId(store), { store, lines: [], missing: [], cents: 0, oldest: '', catalogue: false }]));
  const byId = new Map(stores.map(store => [storeId(store), store]));
  for (const article of basket) {
    const found = pricesOf(article, byId);
    for (const [id, total] of totals) {
      const line = found.get(id) ?? 'unseen';
      if (typeof line === 'string') { total.missing.push({ article, why: line }); continue; }
      const { at, catalogue } = line.seen;
      total.lines.push(line);
      total.cents += line.cents;
      total.catalogue ||= catalogue;
      if (!total.oldest || Date.parse(at) < Date.parse(total.oldest)) total.oldest = at;
    }
  }
  return [...totals.values()].sort((a, b) => b.lines.length - a.lines.length || Number(unseen(a)) - Number(unseen(b)) ||
    a.cents - b.cents || a.store.name.localeCompare(b.store.name, 'fr'));
}

/** How much of the basket a total stands for. @param {Total} total */
export function coverageLabel({ lines, missing }) {
  return `${lines.length} ${lines.length > 1 ? 'articles' : 'article'} sur ${lines.length + missing.length}`;
}
