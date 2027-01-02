// @ts-check
/* What the visitor asks of the products of an article, besides the words that are searched: words that they must not have, what they
 * are made of, and the order they come in. What a product is made of comes from Open Food Facts, or from its name when it says it. What
 * nobody knows is never taken for a yes nor for a no. No DOM and no storage here, so it can be tested on its own. */
import { banning } from './words-of.js';
import { UNITS, unitPrice } from './quantity.js';
import { record, text } from './stores.js';
import { normalize } from './text.js';

/** @typedef {import('./quantity.js').Unit} Unit */
/** @typedef {import('./off.js').Answer} Answer */
/** @typedef {'bio' | 'vegetarien' | 'vegan' | 'gluten' | 'lactose' | 'additifs' | 'palme' | 'transforme' | 'rouge' | 'origine' | 'france'} Made */
/** What a product holds at most, in grams for 100 g or 100 ml. @typedef {{sugar?: number, salt?: number, fat?: number}} Most */
/** What the products are sorted by: `unit` is the price for a kilogram, a litre or a piece, whichever most of them have.
 * @typedef {'price' | 'unit' | 'unit:g' | 'unit:ml' | 'unit:piece' | 'score' | 'sugar'} Sort */
/** Nothing is there that the visitor did not ask for. `unnamed`: the name is a label of the visitor's own, no store is asked for it.
 * `sort`: the first one counts, then the next one between those that are equal.
 * @typedef {{unnamed?: true, banned?: readonly string[], made?: readonly Made[], score?: 'a' | 'b' | 'c' | 'd', most?: Most, sort?: readonly Sort[]}} Rules */

export const MAX_BANNED = 10, MAX_BANNED_LENGTH = 40;
/** @type {readonly Sort[]} */
export const SORTS = ['unit', 'unit:g', 'unit:ml', 'unit:piece', 'price', 'score', 'sugar'];
/** @type {readonly NonNullable<Rules['score']>[]} */
export const SCORES = ['a', 'b', 'c', 'd'];
export const MOSTS = /** @type {const} */ (['sugar', 'salt', 'fat']);

/** @typedef {Exclude<Answer, string>} Facts */
/** A label is filled in by volunteers: a record without it does not say that the product has it, which is a no here. @param {readonly string[]} tags @returns {(facts: Facts) => boolean} */
const label = (...tags) => ({ labels }) => tags.some(tag => labels.includes(tag));
/** What can be asked of a product: what its record says, undefined when it does not know, and what its name says when it does.
 * @type {Record<Made, {said: RegExp, of: (facts: Facts) => boolean | undefined}>} */
const MADE = {
  bio: { said: /\b(?:bio|biologiques?)\b/, of: label('en:organic') },
  vegetarien: { said: /\b(?:vegetarien(?:ne)?s?|vegan|vegetalien(?:ne)?s?)\b/, of: facts => label('en:vegetarian', 'en:vegan')(facts) || (facts.diet && facts.diet !== 'neither') },
  vegan: { said: /\b(?:vegan|vegetalien(?:ne)?s?)\b/, of: facts => label('en:vegan')(facts) || (facts.diet && facts.diet !== 'maybe' ? facts.diet === 'vegan' : undefined) },
  gluten: { said: /\bsans gluten\b/, of: label('en:no-gluten') },
  lactose: { said: /\bsans lactose\b/, of: label('en:no-lactose') },
  additifs: { said: /\bsans additifs?\b/, of: ({ additives }) => (additives === undefined ? undefined : !additives) },
  palme: { said: /\bsans huile de palme\b/, of: ({ palm }) => (palm === undefined ? undefined : !palm) },
  transforme: { said: /(?!)/, of: ({ nova }) => (nova === null ? undefined : nova < 4) },
  rouge: { said: /\blabel rouge\b/, of: label('fr:label-rouge') },
  origine: { said: /\b(?:aop|aoc|igp)\b/, of: label('en:pdo', 'en:pgi') },
  france: { said: /\b(?:origine|made in|fabriquee?s? en) france\b/, of: label('en:made-in-france') },
};
export const MADES = /** @type {readonly Made[]} */ (Object.keys(MADE));

/** A word to ban as it is kept, or empty when it has nothing to compare. @param {string} raw */
export function bannedWord(raw) {
  const word = raw.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim();
  return text(word, MAX_BANNED_LENGTH) && banning([word]) ? word : '';
}

/** Words to ban, each once: « caille » and « Cailles » are one. @param {readonly unknown[]} words @returns {string[]} */
export function bannedWords(words) {
  /** @type {string[]} */
  const kept = [];
  for (const raw of words) {
    const word = typeof raw === 'string' ? bannedWord(raw) : '';
    if (word && kept.length < MAX_BANNED && !banning(kept)?.(word)) kept.push(word);
  }
  return kept;
}

/** The known ones of these, each once, in their order. @template {string} T @param {unknown} values @param {readonly T[]} known @returns {T[]} */
const among = (values, known) => (Array.isArray(values) ? [...new Set(values)].filter(value => known.includes(value)) : []);

/** Rules made again from what was saved or received, always with their keys in this order; undefined without any. What is unreadable is
 * left out alone. @param {unknown} value @returns {Rules | undefined} */
export function readRules(value) {
  if (!record(value)) return undefined;
  const banned = bannedWords(Array.isArray(value.banned) ? value.banned : []), asked = among(value.made, MADES), made = MADES.filter(one => asked.includes(one)), sort = among(value.sort, SORTS);
  const score = SCORES.find(one => one === value.score), given = record(value.most) ? value.most : {};
  const most = Object.fromEntries(MOSTS.flatMap(key => { const grams = given[key]; return typeof grams === 'number' && grams >= 0 && grams <= 100 ? [[key, grams]] : []; }));
  const rules = { ...(value.unnamed === true && { unnamed: /** @type {const} */ (true) }), ...(banned.length && { banned }), ...(made.length && { made }), ...(score && { score }),
    ...(Object.keys(most).length && { most }), ...(sort.length && { sort }) };
  return Object.keys(rules).length ? rules : undefined;
}

/** What these rules say of a product: `out` when one of them is broken, `unknown` when one of them cannot be told.
 * @param {Rules | undefined} rules @returns {(offers: readonly {name: string, brand: string}[], answer: Answer | undefined) => 'fits' | 'unknown' | 'out'} */
export function judge(rules) {
  if (!rules) return () => 'fits';
  const { banned = [], made = [], score, most = {} } = rules, bans = banning(banned);
  return (offers, answer) => {
    // A brand may be banned too. One store that names it so is enough.
    if (bans && offers.some(({ name, brand }) => bans(name) || bans(brand))) return 'out';
    const facts = typeof answer === 'object' ? answer : null, // « non bio » says the opposite.
      names = offers.map(({ name }) => normalize(name).replace(/\s+/g, ' ').replace(/\bnon[ -]\S+/g, ''));
    const told = made.map(one => names.some(name => MADE[one].said.test(name)) || (facts ? MADE[one].of(facts) : undefined));
    if (score) told.push(facts?.nutriscore ? facts.nutriscore <= score : undefined);
    for (const key of MOSTS) {
      const limit = most[key], held = facts?.[key];
      if (limit !== undefined) told.push(held === undefined ? undefined : held <= limit);
    }
    return told.includes(false) ? 'out' : told.includes(undefined) ? 'unknown' : 'fits';
  };
}

/** What these rules ask of the composition that the former ones did not: what suited those may not suit these. @param {Rules | undefined} rules
 * @param {Rules | undefined} former @returns {Rules} */
export function stricter({ made = [], score, most = {} } = {}, { made: madeOf = [], score: scoreOf, most: mostOf = {} } = {}) {
  return { made: made.filter(one => !madeOf.includes(one)), ...(score && (!scoreOf || score < scoreOf) && { score }),
    most: Object.fromEntries(MOSTS.flatMap(key => { const limit = most[key]; return limit !== undefined && limit < (mostOf[key] ?? Infinity) ? [[key, limit]] : []; })) };
}

/** What a product is sorted by: null for what is not known. @typedef {{units: ReadonlyMap<Unit, number>, price: number | null, score: string | null, sugar: number | null}} Measures */

/** @param {readonly {offer: import('./products.js').Offer}[]} sales Of all the stores, or of one: the lowest price of each kind counts.
 * @param {Answer | undefined} answer @returns {Measures} */
export function measures(sales, answer) {
  /** @type {Map<Unit, number>} */
  const units = new Map();
  /** @type {number | null} */
  let price = null;
  for (const { offer } of sales) {
    if (!offer.available || offer.price === null) continue;
    price = Math.min(price ?? Infinity, offer.price);
    const by = unitPrice(offer.unit_price_label);
    if (by) units.set(by.unit, Math.min(units.get(by.unit) ?? Infinity, by.price / by.per));
  }
  const facts = typeof answer === 'object' ? answer : null;
  return { units, price, score: facts?.nutriscore ?? null, sugar: facts?.sugar ?? null };
}

/** The unit that prices are compared in: the one the visitor chose, otherwise the one of most products.
 * @param {Rules | undefined} rules @param {Unit | null} usual @returns {Unit | null} */
export function sortUnit(rules, usual) {
  const chosen = rules?.sort?.find(one => one.startsWith('unit:'))?.slice(5);
  return UNITS.find(unit => unit === chosen) ?? usual;
}

/** The order that the visitor asked for: what is not known comes last. 0 when nothing tells the two apart.
 * @param {readonly Sort[]} sort @param {Unit | null} usual What `unit` stands for. @returns {(a: Measures, b: Measures) => number} */
export function comparing(sort, usual) {
  /** @param {Measures} one @param {Sort} by */
  const value = (one, by) => {
    if (by === 'price' || by === 'score' || by === 'sugar') return one[by];
    const unit = by === 'unit' ? usual : UNITS.find(unit => by === `unit:${unit}`);
    return (unit && one.units.get(unit)) ?? null;
  };
  return (a, b) => {
    for (const by of sort) {
      const first = value(a, by), second = value(b, by);
      if (first === second) continue;
      if (first === null || second === null) return first === null ? 1 : -1;
      return first < second ? -1 : 1;
    }
    return 0;
  };
}
/** The order of the products, on screen as in what the site proposes: the one that the visitor asked for, then the price in the first of `units`
 * that one of the two has, the one without it last, then the price to pay. @param {readonly Sort[]} sort
 * @param {readonly Unit[]} units The most frequent first. @returns {(a: Measures, b: Measures) => number} */
export function ordering(sort, units) {
  const asked = comparing(sort, units[0] ?? null), toPay = comparing(['price'], null);
  return (a, b) => {
    const unit = units.find(unit => a.units.has(unit) || b.units.has(unit));
    return asked(a, b) || (unit ? comparing([`unit:${unit}`], null)(a, b) : 0) || toPay(a, b);
  };
}
/** Whether something of this order is known of a product. @param {readonly Sort[]} sort @param {Unit | null} usual */
export function placeable(sort, usual) {
  /** @type {Measures} */
  const nothing = { units: new Map(), price: null, score: null, sugar: null }, compare = comparing(sort, usual);
  return (/** @type {Measures} */ one) => compare(one, nothing) < 0;
}

/** How each is called on screen. @type {Record<Made, string>} */
export const MADE_NAME = { bio: 'Bio', vegetarien: 'Végétarien', vegan: 'Végan', gluten: 'Sans gluten', lactose: 'Sans lactose', additifs: 'Sans additif', palme: 'Sans huile de palme',
  transforme: 'Pas ultra-transformé', rouge: 'Label Rouge', origine: 'AOP ou IGP', france: 'Fabriqué en France' };
/** @type {Record<Sort, string>} */
export const SORT_NAME = { unit: 'Prix au kilo, au litre ou à la pièce', 'unit:g': 'Prix au kilo', 'unit:ml': 'Prix au litre', 'unit:piece': 'Prix à la pièce', price: 'Prix', score: 'Nutri-Score', sugar: 'Sucres' };
export const MOST_NAME = { sugar: 'Sucres', salt: 'Sel', fat: 'Matières grasses' };
const grams = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
/** @param {string} name In the middle of a sentence. */
const small = name => (name.startsWith('Nutri') ? name : name.charAt(0).toLowerCase() + name.slice(1));

/** « Nutri-Score, puis prix au kilo ». @param {readonly Sort[]} sort */
export const sortLabel = sort => sort.map(by => small(SORT_NAME[by])).join(', puis ');
/** What an article asks of its products, in one line, without its order. Empty without anything. @param {Rules | undefined} rules */
export function rulesLabel({ banned = [], made = [], score, most = {} } = {}) {
  return [banned.length ? `Jamais ${banned.map(word => `«\u00a0${word}\u00a0»`).join(', ')}` : '', ...made.map(one => MADE_NAME[one]),
    score ? `Nutri-Score ${score === 'a' ? 'A' : `${score.toUpperCase()} ou mieux`}` : '',
    ...MOSTS.flatMap(key => (most[key] === undefined ? [] : [`${MOST_NAME[key]}\u00a0: ${grams.format(most[key])}\u00a0g au plus`]))].filter(Boolean).join(' · ');
}
/** What the line of a product says of what the visitor asked about: the sugar when it is sorted or limited by it, and so on. The index only
 * knows the step above.
 * @param {Rules | undefined} rules @param {Answer | undefined} answer */
export function heldLabel(rules, answer) {
  const facts = typeof answer === 'object' ? answer : null;
  return MOSTS.flatMap(key => {
    const held = facts?.[key];
    return held !== undefined && (rules?.most?.[key] !== undefined || (key === 'sugar' && rules?.sort?.includes('sugar'))) ? [`${MOST_NAME[key]}\u00a0${grams.format(held)}\u00a0g${held ? ' au plus' : ''}`] : [];
  }).join(' · ');
}
