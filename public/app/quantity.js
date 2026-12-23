// @ts-check
/* What a package holds, and how many packages a wanted quantity takes. Two things a shop shows are crossed: the
 * text of the packaging, and the price divided by the unit price. What cannot be read for certain is asked to the
 * visitor, never guessed. Grams, millilitres and pieces are never converted into one another.
 * No DOM and no storage here, so it can be tested on its own. */
import { record } from './stores.js';
import { normalize } from './text.js';

/** @typedef {'g' | 'ml' | 'piece'} Unit */
/** A quantity the visitor wants: a whole number. @typedef {{amount: number, unit: Unit}} Need */
/** What the visitor said one package holds, in whole units. @typedef {Partial<Record<Unit, number>>} Holds */
/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./selection.js').SeenPrice} SeenPrice */
/**
 * What one package of a reference holds in one unit, in thousandths of it, so that sums stay whole. `milli` is null
 * when it has to be asked: `other` then says it is sold in another unit, `estimate` what its unit price suggests, and
 * `proposal` a number of pieces to confirm. `disputed` holds, by store, what its price stands for when that is not `milli`.
 * @typedef {{unit: Unit, milli: number | null, about: boolean, said: boolean, other: Unit | null, estimate: number | null,
 *   proposal: number | null, disputed: ReadonlyMap<string, number>}} Content
 */

/** @type {readonly Unit[]} */
export const UNITS = ['g', 'ml', 'piece'];
/** The most that can be asked for, or said of one package. */
export const MOST = { g: 1_000_000, ml: 1_000_000, piece: 999 };

const MASS = new Map([['mg', 1], ['g', 1000], ['kg', 1_000_000]]);
const VOLUME = new Map([['ml', 1000], ['cl', 10_000], ['dl', 100_000], ['l', 1_000_000]]);
/** Packages that hold an amount: "4 pots de 125 g" is multiplied, "4 fruits 500 g" is not. */
const PACK = '(?:pots?|bouteilles?|briques?|briquettes?|boites?|bocaux|bocal|sachets?|paquets?|canettes?|flacons?|tubes?|barquettes?|gourdes?|packs?|lots?|etuis?|sacs?|bidons?|plaquettes?|tablettes?|filets?|cartons?|capsules?|dosettes?)';
/** What is counted besides packages. Not washes, doses or servings: nobody buys those by the piece. */
const PIECE = '(?:pieces?|pcs?|unites?|oeufs?|rouleaux|rouleau|tranches?|steaks?)';
const UNIT = '(mg|kg|g|ml|cl|dl|l)(?![a-z])';
/** A number that does not begin in the middle of another one. */
const NUM = '(?<![\\d.,])(\\d+(?:[.,]\\d+)?)';
const COUNT = '(?<![\\d.,])(\\d+)';
const TIMES = '[x×*]';

const SINGLE = new RegExp(`^(?:${PACK} (?:de |d')?)?${NUM} ?${UNIT}$`);
const MULTIPLIED = new RegExp(`^(?:${PACK} (?:de )?)?${COUNT} ?${TIMES} ?(?:${PACK} (?:de )?)?${NUM} ?${UNIT}$`);
const PACKS_OF = new RegExp(`^(?:${PACK} de )?${COUNT} ${PACK} (?:de |d')${NUM} ?${UNIT}$`);
const ANYWHERE = new RegExp(`(?:${COUNT} ?${TIMES} ?)?${NUM} ?${UNIT}`, 'g');
/** The ways a number of pieces is written: "6 x 1 l", "12 oeufs", and "x12" or "boite de 12" when nothing after says
 * what is counted: "boite de 30 lavages" is not thirty pieces. */
const COUNTS = [`${COUNT} ?${TIMES} ?(?=\\d)`, `${COUNT} ?(?:${PACK}|${PIECE})(?![a-z])`, `(?:(?<![a-z\\d])x ?|${PACK} de )(\\d+)(?=$|,(?!\\d)| ?[;(+-])`]
  .map(way => new RegExp(way, 'g'));

/** @param {string} raw */
const fold = raw => normalize(raw).replace(/\s+/g, ' ')
  .replace(/(?<![a-z])(?:kilogrammes?|kilos?)(?![a-z])/g, 'kg').replace(/(?<![a-z])(?:grammes?|gr)(?![a-z])/g, 'g').replace(/(?<![a-z])litres?(?![a-z])/g, 'l');

/** @param {string} number @param {string} unit @returns {{unit: Unit, milli: number} | null} */
function amount(number, unit) {
  const factor = MASS.get(unit) ?? VOLUME.get(unit) ?? 0;
  // "1.000 g" may be a thousand grams or one: small units are not written with three decimals.
  if (factor < 1_000_000 && /[.,]\d{3,}$/.test(number)) return null;
  const milli = Math.round(Number(number.replace(',', '.')) * factor);
  return milli > 0 && milli <= 1e9 ? { unit: MASS.has(unit) ? 'g' : 'ml', milli } : null;
}

/** @param {{unit: Unit, milli: number} | null} one @param {string} count */
function times(one, count) {
  const n = Number(count);
  return one && n >= 1 && n <= MOST.piece ? { unit: one.unit, milli: one.milli * n } : null;
}

/** The weight or the volume a packaging text states, when the whole text says only that.
 * @param {string} raw @returns {{unit: Unit, milli: number, about: boolean} | null} */
export function readAmount(raw) {
  let about = false;
  const text = fold(raw).replace(/(?<![a-z])(?:environ|env\.?)(?![a-z])|[~≈]/g, () => { about = true; return ' '; })
    .replace(/\s+/g, ' ').trim().replace(/^(?:le |la |les |l'|une? )/, '');
  const one = text.match(SINGLE), many = text.match(MULTIPLIED) ?? text.match(PACKS_OF);
  const found = one ? amount(one[1] ?? '', one[2] ?? '') : many ? times(amount(many[2] ?? '', many[3] ?? ''), many[1] ?? '') : null;
  return found && { ...found, about };
}

/** The number of pieces a text states. Nothing when it states two different ones: "2 boîtes de 6 œufs".
 * @param {string} raw @returns {number | null} */
export function readPieces(raw) {
  const text = fold(raw);
  if (/^(?:a )?(?:la |l')?(?:piece|unite)$/.test(text)) return 1;
  const counts = new Set(COUNTS.flatMap(way => [...text.matchAll(way)].map(found => Number(found[1]))));
  const [count = 0] = counts;
  return counts.size === 1 && count >= 1 && count <= MOST.piece ? count : null;
}

/** What a package holds according to its price and its unit price, both rounded to the cent by the shop: `off` is how
 * far this may be from the truth. @param {SeenPrice} seen @returns {{unit: Unit, milli: number, off: number} | null} */
function implied(seen) {
  const label = fold(seen.unit).match(/^(\d+(?:[.,]\d+)?) ?(?:€|eur(?:os?)?) ?(?:\/|le |la |l'|par )? ?(100 ?)?(kg|g|cl|ml|l|piece|pce|unite|u)\.?$/);
  if (!label || seen.price === null) return null;
  const price = Number((label[1] ?? '').replace(',', '.')), per = (MASS.get(label[3] ?? '') ?? VOLUME.get(label[3] ?? '') ?? 1000) * (label[2] ? 100 : 1);
  if (!(price > 0)) return null;
  const off = 0.005 / seen.price + 0.005 / price + 0.005;
  // Too coarse to tell anything.
  return off > 0.1 ? null : { unit: MASS.has(label[3] ?? '') ? 'g' : VOLUME.has(label[3] ?? '') ? 'ml' : 'piece', milli: seen.price / price * per, off };
}

/** @param {{milli: number, off: number}} by @param {number} milli */
const agrees = (by, milli, more = 0) => Math.abs(by.milli / milli - 1) <= by.off + more;

/**
 * What one package of a reference holds. What the visitor said comes first. Otherwise its packaging text, or a number
 * of a longer text or of its name that the unit price of a shop confirms.
 * @param {Reference} reference @param {Unit} unit @returns {Content}
 */
export function contentOf(reference, unit) {
  const said = reference.holds?.[unit];
  /** @type {Content} */
  const nothing = { unit, milli: null, about: false, said: false, other: null, estimate: null, proposal: null, disputed: new Map() };
  if (said) return { ...nothing, milli: said * 1000, said: true };
  const labels = reference.prices.flatMap(seen => { const by = implied(seen); return by ? [{ store: seen.store, ...by }] : []; });
  const same = labels.filter(by => by.unit === unit), stated = readAmount(reference.quantity), all = `${reference.quantity} ${reference.name}`;
  let milli = null, about = false, proposal = null;
  if (unit === 'piece') {
    const written = readPieces(reference.quantity), named = readPieces(reference.name), first = same[0];
    if (written) milli = written * 1000;
    else if (named && same.some(by => agrees(by, named * 1000))) milli = named * 1000;
    // One pot of 470 g is most likely one piece, but nobody wrote it.
    else proposal = named ?? (first ? Math.max(1, Math.round(first.milli / 1000)) : stated ? 1 : null);
  } else if (stated) {
    if (stated.unit !== unit) return { ...nothing, other: stated.unit };
    ({ milli, about } = stated);
  } else {
    const numbers = [...fold(all).matchAll(ANYWHERE)].flatMap(found => { const one = amount(found[2] ?? '', found[3] ?? ''); return [times(one, found[1] ?? ''), one]; });
    milli = numbers.find(one => one?.unit === unit && same.some(by => agrees(by, one.milli)))?.milli ?? null;
    // Sold by the litre, wanted in grams.
    if (milli === null && !same.length && labels[0] && labels[0].unit !== 'piece') return { ...nothing, other: labels[0].unit };
  }
  if (milli === null) return { ...nothing, estimate: same[0]?.milli ?? null, proposal };
  const known = milli;
  return { ...nothing, milli, about, disputed: new Map(same.filter(by => !agrees(by, known, about ? 0.1 : 0)).map(by => [by.store, by.milli])) };
}

/** Whether the visitor has to say what a package holds. @param {Content} content */
export function toAsk(content) {
  return content.disputed.size > 0 || (content.milli === null && !content.other);
}

/**
 * How many whole packages a quantity takes at one price, what they hold together and what they cost, in cents. Null
 * when it cannot be said: unavailable, unknown content, or a price that stands for another content.
 * @param {Need} need @param {Content} content @param {SeenPrice} seen
 */
export function packagesFor(need, content, seen) {
  if (seen.price === null || content.milli === null || content.unit !== need.unit || content.disputed.has(seen.store)) return null;
  const count = Math.ceil(need.amount * 1000 / content.milli);
  return { count, milli: count * content.milli, cents: count * Math.round(seen.price * 100) };
}

/** The unit most likely wanted for these references: the one the first readable packaging is sold in.
 * @param {readonly Reference[]} references @returns {Unit} */
export function likelyUnit(references) {
  for (const { quantity } of references) { const unit = readAmount(quantity)?.unit; if (unit) return unit; }
  return references.some(({ quantity }) => readPieces(quantity)) ? 'piece' : 'g';
}

const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

/** @param {number} milli Thousandths of the unit. @param {Unit} unit */
export function amountLabel(milli, unit) {
  return `${numbers.format(milli / 1000)}\u00a0${unit !== 'piece' ? unit : milli >= 2000 ? 'pièces' : 'pièce'}`;
}

/** @param {Need} need */
export function needLabel(need) { return amountLabel(need.amount * 1000, need.unit); }

/** What was typed for a quantity: a whole number, or null when the field is empty, or why it is refused.
 * @param {string} raw @param {Unit} unit @returns {{amount: number | null, refusal: string}} */
export function typedAmount(raw, unit) {
  const typed = raw.replace(/\s/g, ''), value = /^\d{1,9}$/.test(typed) ? Number(typed) : 0;
  if (!typed) return { amount: null, refusal: '' };
  return value >= 1 && value <= MOST[unit] ? { amount: value, refusal: '' }
    : { amount: null, refusal: `Indiquez un nombre entier, de 1 à ${amountLabel(MOST[unit] * 1000, unit)}.` };
}

/** @param {unknown} value @returns {value is Unit} */
export function isUnit(value) { return UNITS.some(unit => unit === value); }

/** @param {unknown} value @param {Unit} unit @returns {value is number} */
const allowed = (value, unit) => Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= MOST[unit];

/** A quantity read back from storage; nothing when it is not one. @param {unknown} value @returns {Need | undefined} */
export function readNeed(value) {
  return record(value) && isUnit(value.unit) && allowed(value.amount, value.unit) ? { amount: value.amount, unit: value.unit } : undefined;
}

/** What the visitor said of a package, read back from storage. @param {unknown} value @returns {Holds | undefined} */
export function readHolds(value) {
  if (!record(value)) return undefined;
  /** @type {Holds} */
  const holds = {};
  for (const unit of UNITS) { const amount = value[unit]; if (allowed(amount, unit)) holds[unit] = amount; }
  return Object.keys(holds).length ? holds : undefined;
}
