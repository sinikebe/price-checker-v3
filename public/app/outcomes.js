// @ts-check
/* « Où acheter »: the few ways to buy the list that are worth telling. Everything in the best store, in the best two, in the
 * stores left ticked, and in each other store alone. A way that leaves articles out is never said to cost less: the articles
 * come first, and what one way saves is counted on the articles it shares with the best store. No DOM and no storage here, so
 * it can be tested on its own. */
import { splitBasket } from './split.js';
import { storeId } from './stores.js';
import { basketTotals } from './totals.js';

/** @typedef {import('./totals.js').Article} Article */
/** @typedef {import('./totals.js').Line} Line */
/** @typedef {import('./totals.js').Total} Total */
/** @typedef {import('./split.js').Split} Split */
/** @typedef {import('./stores.js').Store} Store */

/** A way to buy next to the best store: `saving` is what the articles they share cost less, in cents, negative when they cost
 * more; `same` how many they share, `more` how many only this way has and `fewer` how many only the best store has. `about` says
 * that one of the prices compared rests on a content given as about right.
 * @typedef {{saving: number, same: number, more: number, fewer: number, about: boolean}} Versus */
/** Several stores together: `stores` are those where something is bought, in the order of the totals.
 * @typedef {{split: Split, stores: Total[], versus: Versus}} Several */
/**
 * `count` is how many articles the list has: every way is told out of it. `best` is null while no store has a price. `pair` is
 * null unless two stores have more articles than the best one, or as many for less. `split` is null unless all the stores
 * together do better still than the pair: it then holds what the stores left ticked come to, which may be no better any more
 * (`better`), so that the visitor sees what unticking does. `others` are the other stores alone, in the order of the totals.
 * @typedef {{count: number, totals: Total[], best: Total | null, pair: Several | null, split: (Several & {better: boolean}) | null, others: Total[]}} Outcomes
 */

/** Whether a way has more articles than another or, with as many, costs less.
 * @param {{count: number, cents: number}} one @param {{count: number, cents: number}} other */
const beats = (one, other) => one.count > other.count || (one.count === other.count && one.cents < other.cents);

/** What is bought for each article in a split. @param {Split} split @returns {Map<Article, Line>} */
function bought({ parts }) {
  /** @type {Map<Article, Line>} */
  const lines = new Map();
  for (const { ticked, picks } of parts) if (ticked) for (const { line } of picks) lines.set(line.article, line);
  return lines;
}

/** @param {Split} split @param {Total} best @returns {Versus} */
function versus(split, best) {
  const lines = bought(split);
  let saving = 0, same = 0, about = false;
  for (const line of best.lines) {
    const here = lines.get(line.article);
    if (!here) continue;
    same++; saving += line.cents - here.cents;
    about ||= !!line.content?.about || !!here.content?.about;
  }
  return { saving, same, more: lines.size - same, fewer: best.lines.length - same, about };
}

/** @param {Split} split @param {Total} best @returns {Several} */
const several = (split, best) => ({ split, stores: split.parts.filter(({ ticked, picks }) => ticked && picks.length).map(({ total }) => total), versus: versus(split, best) });

/** The two stores that have the most articles together and, with as many, cost the least. Every pair is tried on plain numbers:
 * two hundred stores make twenty thousand of them.
 * @param {readonly Article[]} items @param {readonly Total[]} totals The best one first. @returns {Split | null} */
function bestPair(items, totals) {
  const having = totals.filter(({ lines }) => lines.length), at = new Map(items.map((item, index) => [item, index]));
  /** What each article costs in each store, -1 without a price. */
  const costs = having.map(({ lines }) => {
    const row = new Array(items.length).fill(-1);
    for (const line of lines) { const index = at.get(line.article); if (index !== undefined) row[index] = line.cents; }
    return row;
  });
  /** @type {{first: number, second: number, count: number, cents: number} | null} */
  let found = null;
  for (let first = 0; first < costs.length; first++) for (let second = first + 1; second < costs.length; second++) {
    let count = 0, cents = 0;
    for (let index = 0; index < items.length; index++) {
      const a = costs[first][index], b = costs[second][index];
      if (a < 0 && b < 0) continue;
      count++; cents += a < 0 ? b : b < 0 ? a : Math.min(a, b);
    }
    // At the same count and cost, the first pair stays: it has the stores that are the best alone.
    if (!found || beats({ count, cents }, found)) found = { first, second, count, cents };
  }
  return found && splitBasket(items, [having[found.first], having[found.second]], new Set());
}

/**
 * @param {readonly Article[]} items The whole list: an article without any price is missing everywhere.
 * @param {readonly Store[]} stores Those the visitor chose. @param {ReadonlySet<string>} unticked The identities of those left out of the split.
 * @returns {Outcomes}
 */
export function outcomes(items, stores, unticked) {
  const totals = items.length ? basketTotals(items, stores) : [], [first] = totals, best = first?.lines.length ? first : null;
  /** @type {Outcomes} */
  const alone = { count: items.length, totals, best, pair: null, split: null, others: totals.slice(1) };
  if (!best) return { ...alone, others: [] };
  const single = { count: best.lines.length, cents: best.cents }, two = bestPair(items, totals);
  if (!two || !beats(two, single)) return alone;
  const pair = several(two, best), all = splitBasket(items, totals, new Set());
  // No fewer stores can do better than all of them: when these do not, there is nothing to choose.
  if (!beats(all, two) || several(all, best).stores.length < 3) return { ...alone, pair };
  const ticked = totals.some(({ store }) => unticked.has(storeId(store))) ? splitBasket(items, totals, unticked) : all;
  return { ...alone, pair, split: { ...several(ticked, best), better: beats(ticked, two) } };
}

/** What has to be said for the totals to be honest: how many products are only proposed by the site, with the first article
 * that has one; how many articles are counted for one package because no quantity was given, with the first of them; whether a total is about right,
 * and whether the mode of a price was not confirmed.
 * @param {readonly (Article & {chosen?: boolean})[]} items @param {Outcomes} outcome
 * @returns {{proposed: number, first: string, packages: number, bare: string, about: boolean, catalogue: boolean}} */
export function notes(items, { totals, pair, split }) {
  const counted = new Set(totals.flatMap(({ lines }) => lines.map(({ article }) => article)));
  const proposed = items.filter(item => item.chosen === false && counted.has(item)), bare = items.filter(item => !item.need && counted.has(item));
  return {
    proposed: proposed.length, first: proposed[0]?.id ?? '', packages: bare.length, bare: bare[0]?.id ?? '',
    about: totals.some(({ about }) => about) || !!pair?.split.about || !!split?.split.about, catalogue: totals.some(({ catalogue }) => catalogue),
  };
}
