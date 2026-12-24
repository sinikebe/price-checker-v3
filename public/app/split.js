// @ts-check
/* The basket split over several stores: each article where it costs the least among the stores left ticked, and what
 * each store makes the visitor save. It only rests on the totals of the stores. No DOM and no storage here, so it can
 * be tested on its own. */
import { MAX_SELECTED, storeId } from './stores.js';
import { better } from './totals.js';

/** @typedef {import('./basket.js').Article} Article */
/** @typedef {import('./totals.js').Line} Line */
/** @typedef {import('./totals.js').Missing} Missing */
/** @typedef {import('./totals.js').Total} Total */

/** Where the stores the visitor unticked are saved. The others count, one chosen later included. */
export const UNTICKED_KEY = 'price-checker.split.unticked';

/** An article to buy in a store, and the ticked store where it would cost the least otherwise, if any has it.
 * @typedef {{line: Line, next: {total: Total, line: Line} | null}} Pick */
/** One store in the split. Ticked, `picks` are the articles to buy there; otherwise, those that would be if it were.
 * `saving` is what they cost less there than in the other ticked stores, and `needed` how many no other ticked store
 * has: unticking it, or ticking it, changes the split by exactly that. `about` and `since`, the oldest of the prices
 * compared, are about the saving.
 * @typedef {{total: Total, ticked: boolean, picks: Pick[], cents: number, saving: number, needed: number, about: boolean, since: string, oldest: string}} Part */
/** An article no ticked store can count. `unticked`: another store has a price for it.
 * @typedef {Missing | {article: Article, why: 'unticked', seen: null}} Left */
/** `alone` is the best ticked store to buy everything in, `saving` what the split costs less than it for the articles
 * it has, and `more` how many others the split has.
 * @typedef {{parts: Part[], count: number, missing: Left[], cents: number, about: boolean, oldest: string, alone: {total: Total, saving: number, more: number, about: boolean, since: string} | null}} Split */

/** @param {string | null} raw What was saved. @returns {Set<string>} The identities of the stores. */
export function parseUnticked(raw) {
  try {
    const data = JSON.parse(raw ?? '[]');
    return new Set(Array.isArray(data) ? data.filter(id => typeof id === 'string').slice(-MAX_SELECTED) : []);
  } catch { return new Set(); }
}

/** The oldest of the prices of these lines, empty without any. @param {readonly Line[]} lines */
const oldestOf = lines => lines.reduce((oldest, { seen: { at } }) => !oldest || Date.parse(at) < Date.parse(oldest) ? at : oldest, '');
/** @param {Line} line */
const isAbout = line => !!line.content?.about;

/** @param {readonly Article[]} basket @param {readonly Total[]} totals What it costs in each store, the best one first.
 * @param {ReadonlySet<string>} unticked @returns {Split} The stores stay in the order of the totals, whatever is ticked. */
export function splitBasket(basket, totals, unticked) {
  const on = totals.filter(({ store }) => !unticked.has(storeId(store)));
  /** What each article costs in each store that has it. @type {Map<Article, Map<Total, Line>>} */
  const offers = new Map(basket.map(article => [article, new Map()]));
  for (const total of totals) for (const line of total.lines) offers.get(line.article)?.set(total, line);
  /** The lowest cost of an article in these stores, and all those that have it at that cost.
   * @param {Article} article @param {readonly Total[]} stores */
  const lowest = (article, stores) => {
    /** @type {{total: Total, line: Line}[]} */
    let best = [];
    for (const total of stores) {
      const line = offers.get(article)?.get(total);
      if (!line || (best[0] && best[0].line.cents < line.cents)) continue;
      best = best[0]?.line.cents === line.cents ? [...best, { total, line }] : [{ total, line }];
    }
    return best;
  };

  /** Where each article is bought. @type {Map<Article, {total: Total, line: Line}>} */
  const bought = new Map();
  let left = basket.map(article => ({ article, best: lowest(article, on) })).filter(({ best }) => best.length);
  // At the same cost, the fewest stores: first one that is needed for another article, then the one with the most.
  const needed = new Set(left.filter(({ best }) => best.length === 1).map(({ best }) => best[0]?.total));
  while (left.length) {
    /** @type {Map<Total, number>} */
    const count = new Map();
    for (const { best } of left) for (const { total } of best) count.set(total, (count.get(total) ?? 0) + 1);
    const [store] = on.filter(total => count.has(total))
      .sort((a, b) => Number(needed.has(b)) - Number(needed.has(a)) || (count.get(b) ?? 0) - (count.get(a) ?? 0));
    left = left.filter(({ article, best }) => {
      const here = best.find(({ total }) => total === store);
      if (here) bought.set(article, here);
      return !here;
    });
  }

  const parts = totals.map(total => {
    const ticked = on.includes(total), others = on.filter(other => other !== total);
    /** @type {Pick[]} */
    const picks = [];
    for (const article of basket) {
      const line = offers.get(article)?.get(total), next = lowest(article, others)[0] ?? null;
      if (line && (ticked ? bought.get(article)?.total === total : !next || line.cents < next.line.cents)) picks.push({ line, next });
    }
    const compared = picks.filter(({ next }) => next);
    return { total, ticked, picks, cents: picks.reduce((sum, { line }) => sum + line.cents, 0), needed: picks.length - compared.length,
      saving: compared.reduce((sum, { line, next }) => sum + (next?.line.cents ?? 0) - line.cents, 0),
      about: compared.some(({ line, next }) => isAbout(line) || (next && isAbout(next.line))),
      since: oldestOf(compared.flatMap(({ line, next }) => next ? [line, next.line] : [line])), oldest: oldestOf(picks.map(({ line }) => line)) };
  });

  const lines = [...bought.values()].map(({ line }) => line), alone = on[0]?.lines.length ? on[0] : null;
  const same = alone?.lines.map(line => ({ line, here: bought.get(line.article)?.line ?? line })) ?? [];
  return {
    parts, count: lines.length, cents: lines.reduce((sum, { cents }) => sum + cents, 0), about: lines.some(isAbout), oldest: oldestOf(lines),
    missing: basket.filter(article => !bought.has(article)).map(article => {
      if (offers.get(article)?.size) return { article, why: 'unticked', seen: null };
      /** @type {Missing | undefined} */
      let why;
      for (const { missing } of on) for (const one of missing) if (one.article === article && better(one, why)) why = one;
      return why ?? { article, why: 'unseen', seen: null };
    }),
    alone: alone && { total: alone, saving: same.reduce((sum, { line, here }) => sum + line.cents - here.cents, 0),
      more: lines.length - same.length, about: same.some(({ line, here }) => isAbout(line) || isAbout(here)), since: oldestOf(same.flatMap(({ line, here }) => [line, here])) },
  };
}
