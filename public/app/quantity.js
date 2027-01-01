// @ts-check
/* What a package holds, and how many packages a wanted quantity takes. Two things a shop shows are crossed: the
 * text of the packaging, and the price divided by the unit price. What cannot be read for certain is asked to the
 * visitor, never guessed. Grams, millilitres and pieces are never converted into one another.
 * No DOM and no storage here, so it can be tested on its own. */
import { record } from './stores.js';
import { normalize } from './text.js';

/** @typedef {'g' | 'ml' | 'piece'} Unit */
/** What a quantity wanted is counted in: what compares, or 'pack', a number of packages whatever they hold. @typedef {Unit | 'pack'} NeedUnit */
/** A quantity the visitor wants: a whole number. @typedef {{amount: number, unit: NeedUnit}} Need */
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
/** What a quantity wanted may be counted in, packages first: they need nothing read on a packaging. @type {readonly NeedUnit[]} */
export const NEEDS = ['pack', 'g', 'ml', 'piece'];
/** The most that can be asked for, or said of one package. */
export const MOST = { g: 1_000_000, ml: 1_000_000, piece: 999, pack: 99 };

const MASS = new Map([['mg', 1], ['g', 1000], ['kg', 1_000_000]]);
const VOLUME = new Map([['ml', 1000], ['cl', 10_000], ['dl', 100_000], ['l', 1_000_000]]);
/** Packages that hold an amount: "4 pots de 125 g" is multiplied, "4 fruits 500 g" is not. */
const PACK = '(?:pots?|bouteilles?|briques?|briquettes?|boites?|bocaux|bocal|sachets?|sacs?|paquets?|canettes?|flacons?|tubes?|barquettes?|gourdes?|packs?|lots?|etuis?|bidons?|plaquettes?|tablettes?|filets?|cartons?|capsules?|dosettes?)(?![a-z])';
/** With a volume, their size rather than what they hold: "20 sacs de 30 l", "50 sachets de 1 l". */
const BAG = /(?<![a-z])(?:sac|sachet)s?(?![a-z])/;
/** What is counted besides packages. Not washes, doses or servings: nobody buys those by the piece. */
const PIECE = '(?:pieces?|pcs?|unites?|oeufs?|rouleaux|rouleau|tranches?|steaks?)(?![a-z])';
const UNIT = '(mg|kg|g|ml|cl|dl|l)(?![a-z])';
/** Numbers that do not begin in the middle of another one. */
const NUM = '(?<![\\d.,])(\\d+(?:[.,]\\d+)?)';
const COUNT = '(?<![\\d.,])(\\d+)';
const TIMES = '[x×*]';

const SINGLE = new RegExp(`^(?:${PACK} (?:de |d')?)?${NUM} ?${UNIT}$`);
const MULTIPLIED = new RegExp(`^(?:${PACK} (?:de )?)?${COUNT} ?${TIMES} ?(?:${PACK} (?:de )?)?${NUM} ?${UNIT}$`);
const PACKS_OF = new RegExp(`^(?:${PACK} de )?${COUNT} ${PACK} (?:de |d')${NUM} ?${UNIT}$`);
/** "125 g x 4" */
const TIMES_AFTER = new RegExp(`^(?:${PACK} (?:de )?)?${NUM} ?${UNIT} ?${TIMES} ?(\\d+)$`);
const ANYWHERE = new RegExp(`(?:${COUNT} ?${TIMES} ?)?${NUM} ?${UNIT}(?: ?${TIMES} ?(\\d+)(?![\\d.,]))?`, 'g');

/** The only ways a number of pieces is taken as it is written, each a whole text. An amount in it is first replaced by
 * "#". Anything more, as in "12 + 4 rouleaux", "2 à 3 pièces" or "1 sachet de 10 madeleines", is asked. */
const COUNTED = [`(?:${PACK} (?:de )?)?(\\d+) ?(?:${PACK}|${PIECE})(?: ?[,(-]? ?(?:de )?#\\)?)?`, `(?:${PACK} (?:de )?)?(\\d+) ?${TIMES} ?(?:${PACK} (?:de )?)?#`,
  `(?:${PACK} (?:de )?)?# ?${TIMES} ?(\\d+)`, `# ?[,(-]? ?(\\d+) ?(?:${PACK}|${PIECE})\\)?`, `${PACK} de (\\d+)`, `x ?(\\d+)`].map(way => new RegExp(`^${way}$`));
/** One package is not one piece: "1 paquet" may hold any number of them. */
const ONE = new RegExp(`(?<!\\d)1 ?${PIECE}`);
/** What makes a number less than certain, even when a price agrees with it: shops may not count what is free. */
const VAGUE = /(?<![a-z])(?:environ|env|minimum|maximum|(?:mini|maxi)(?=\.? ?\d)|moins|offerte?s?|gratuite?s?)(?![a-z])|[~≈+]/;
/** Where a longer text, such as a name, may state a number to propose. */
const NEAR_COUNT = new RegExp(`${COUNT} ?(?:${PACK}|${PIECE}|${TIMES} ?#)|(?:(?<![a-z\\d])x ?|${PACK} de |# ?${TIMES} ?)(\\d+)(?=$|,| ?[;(+])`);
/** Sizes, shares and grades, which count nothing. */
const MEASURE = /\d+(?:[.,]\d+)?(?: ?[x×*] ?\d+(?:[.,]\d+)?)* ?(?:%|°|[cm]?m(?![a-z]))|(?<![a-z])(?:intensite|taille|calibre) ?\d+(?: ?[/-] ?\d+)?/g;
/** Plurals that are not pieces. */
const OTHERS = '(?:epaisseurs|plis|feuilles|lavages|doses|portions|personnes|ans|mois|jours|cereales|fruits|legumes|fromages|saisons)(?![a-z])';
/** Every number a name may give to pieces: before a package, a piece or any other plural, with at most one word between
 * them, before a sign, or after "x", a package or "par". Not a last number alone, nor one in letters. */
const NAMED = new RegExp(`${COUNT} ?(?:[+)]|${TIMES}|(?!${OTHERS})(?:[a-z'-]+ )?(?:${PACK}|${PIECE}|(?!${OTHERS})[a-z]{2,}[sx](?![a-z])))|(?<![a-z])(?:${TIMES} ?|${PACK} (?:de )?|par )(\\d+)`, 'g');
/** A text that says what its pieces are. A price for each of them then settles their number, where "le lot de 2" may be
 * priced by the box. */
const PIECES_SAID = /^\d+ ?(?:oeufs|rouleaux|tranches|steaks)(?![a-z])/;

/** « 1 000 g » is a thousand grams, where « 1 500 g » may be one package of 500 g: no number begins with a zero. @param {string} raw */
const fold = raw => normalize(raw).replace(/\s+/g, ' ')
  .replace(/(?<![a-z])(?:kilogrammes?|kilos?)(?![a-z])/g, 'kg').replace(/(?<![a-z])(?:grammes?|gr)(?![a-z])/g, 'g').replace(/(?<![a-z])litres?(?![a-z])/g, 'l')
  .replace(/(?<![\d.,])(\d{1,3}) (?=0\d\d ?(?:g|ml)(?![a-z]))/g, '$1');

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

const ARTICLE = /^(?:le |la |les |l'|une? )/;

/** The weight or the volume a packaging text states, when the whole text says only that. `count` is the number of packages it
 * multiplies, to tell two packs apart and not to count pieces: « 4 x 125 g environ » has 4, which `readPieces` does not take.
 * @param {string} raw @returns {{unit: Unit, milli: number, about: boolean, count: number} | null} */
export function readPacks(raw) {
  let about = false;
  const text = fold(raw).replace(/(?<![a-z])(?:environ|env\.?)(?![a-z])|[~≈]/g, () => { about = true; return ' '; })
    .replace(/\s+/g, ' ').trim().replace(ARTICLE, '');
  const one = text.match(SINGLE), many = text.match(MULTIPLIED) ?? text.match(PACKS_OF), after = text.match(TIMES_AFTER);
  const found = one ? amount(one[1] ?? '', one[2] ?? '') : many ? times(amount(many[2] ?? '', many[3] ?? ''), many[1] ?? '')
    : after ? times(amount(after[1] ?? '', after[2] ?? ''), after[3] ?? '') : null;
  const count = one ? 1 : Number(many ? many[1] : after?.[3]);
  // Bags to fill: "50 sachets de 1 l", and "30 l x 20" may be some too.
  return found && !(found.unit === 'ml' && !one && (after || BAG.test(text))) ? { ...found, about, count } : null;
}

/** What `readPacks` says, whatever the packages. @param {string} raw @returns {{unit: Unit, milli: number, about: boolean} | null} */
export function readAmount(raw) {
  const read = readPacks(raw);
  return read && { unit: read.unit, milli: read.milli, about: read.about };
}

/** A text with each weight or volume replaced by "#", so that only other numbers are left. @param {string} raw */
const withoutAmounts = raw => fold(raw).replace(ANYWHERE, (_, count, _number, _unit, after) => `${count ? `${count} x ` : ''}#${after ? ` x ${after}` : ''}`);

/** The number of pieces a packaging text states for certain, when the whole text says only that.
 * @param {string} raw @returns {number | null} */
export function readPieces(raw) {
  const text = withoutAmounts(raw).replace(ARTICLE, '');
  if (/^(?:a )?(?:la |l')?(?:piece|unite)$/.test(text)) return 1;
  const count = Number(COUNTED.map(way => text.match(way)?.[1]).find(Boolean) ?? 0);
  return count >= 1 && count <= MOST.piece && (count > 1 || ONE.test(text)) ? count : null;
}

/** A number of pieces a longer text may state, to propose and never to take: the only number there is besides amounts.
 * @param {string} raw @returns {number | null} */
function likelyPieces(raw) {
  const text = withoutAmounts(raw), near = text.match(NEAR_COUNT), count = Number(near?.[1] ?? near?.[2] ?? 0);
  return text.match(/\d+/g)?.length === 1 && count >= 1 && count <= MOST.piece ? count : null;
}

/** The numbers in a name besides amounts, and those it may give to pieces. @param {string} name */
function namedNumbers(name) {
  const text = withoutAmounts(name);
  return { any: (text.match(/\d+/g) ?? []).map(Number), pieces: [...text.replace(MEASURE, ' ').matchAll(NAMED)].map(found => Number(found[1] ?? found[2])) };
}

/** What a shop asks for a kilogram, a litre or a piece, as it writes it: euros for `per` thousandths of the unit.
 * @param {string} raw @returns {{unit: Unit, price: number, per: number} | null} */
export function unitPrice(raw) {
  const label = fold(raw).match(/^(\d+(?:[.,]\d+)?) ?(?:€|eur(?:os?)?) ?\/? ?(?:le |la |l'|par )?(?:1 ?|(100 ?))?(kg|g|cl|ml|l|piece|pce|unite|u)\.?$/);
  if (!label) return null;
  const price = Number((label[1] ?? '').replace(',', '.')), per = (MASS.get(label[3] ?? '') ?? VOLUME.get(label[3] ?? '') ?? 1000) * (label[2] ? 100 : 1);
  return price > 0 ? { unit: MASS.has(label[3] ?? '') ? 'g' : VOLUME.has(label[3] ?? '') ? 'ml' : 'piece', price, per } : null;
}

/** What a package holds according to its price and its unit price, both rounded to the cent by the shop: `off` is how
 * far this may be from the truth. @param {SeenPrice} seen @returns {{unit: Unit, milli: number, off: number} | null} */
function implied(seen) {
  const by = unitPrice(seen.unit);
  if (!by || seen.price === null) return null;
  const off = 0.005 / seen.price + 0.005 / by.price + 0.005;
  // Too coarse to tell anything.
  return off > 0.1 ? null : { unit: by.unit, milli: seen.price / by.price * by.per, off };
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
    const written = readPieces(reference.quantity), first = same[0], named = VAGUE.test(fold(all)) ? null : likelyPieces(all);
    const priced = first ? Math.min(MOST.piece, Math.max(1, Math.round(first.milli / 1000))) : null;
    if (written) {
      // The name may say otherwise. "La pièce" is how a product is sold as much as what it holds: any number is a doubt.
      const { any, pieces } = namedNumbers(reference.name), [only] = pieces;
      // Shops do not always count what is free: with "+ 4 offerts" in the name, the price settles nothing.
      const confirmed = PIECES_SAID.test(fold(reference.quantity)) && !VAGUE.test(fold(reference.name)) && same.some(by => agrees(by, written * 1000));
      if (confirmed || (written === 1 ? any : pieces).every(count => count === written)) milli = written * 1000;
      else if (written === 1 && any.length === 1 && only && only <= MOST.piece) proposal = only;
    }
    else if (named && same.some(by => agrees(by, named * 1000))) milli = named * 1000;
    // "12 + 4 rouleaux": the name most likely repeats one of these numbers, the price is that of all of them.
    else if ((withoutAmounts(reference.quantity).match(/\d+/g)?.length ?? 0) > 1) proposal = priced;
    // One pot of 470 g is most likely one piece, but nobody wrote it.
    else proposal = likelyPieces(reference.quantity) ?? likelyPieces(reference.name) ?? priced ?? (stated ? 1 : null);
  } else if (stated) {
    if (stated.unit !== unit) return { ...nothing, other: stated.unit };
    ({ milli, about } = stated);
  } else {
    const numbers = [...fold(all).matchAll(ANYWHERE)].flatMap(found => { const one = amount(found[2] ?? '', found[3] ?? ''); return [times(one, found[1] ?? ''), times(one, found[4] ?? ''), one]; });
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
 * when it cannot be said: unavailable, unknown content, or a price that stands for another content. A number of packages
 * is that number, whatever they hold: `milli` is null then, and no content is needed.
 * @param {Need} need @param {Content | null} content @param {SeenPrice} seen
 * @returns {{count: number, milli: number | null, cents: number} | null}
 */
export function packagesFor(need, content, seen) {
  if (seen.price === null) return null;
  if (need.unit === 'pack') return { count: need.amount, milli: null, cents: need.amount * Math.round(seen.price * 100) };
  if (!content || content.milli === null || content.unit !== need.unit || content.disputed.has(seen.store)) return null;
  const count = Math.ceil(need.amount * 1000 / content.milli);
  return { count, milli: count * content.milli, cents: count * Math.round(seen.price * 100) };
}

const numbers = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 });

/** An amount as people say it: from a thousand grams or millilitres on, in kilograms or litres.
 * @param {number} milli Thousandths of the unit. @param {Unit} unit */
export function amountLabel(milli, unit) {
  if (unit === 'piece') return `${numbers.format(milli / 1000)}\u00a0${milli >= 2000 ? 'pièces' : 'pièce'}`;
  return milli >= 1_000_000 ? `${numbers.format(milli / 1_000_000)}\u00a0${unit === 'g' ? 'kg' : 'l'}` : `${numbers.format(milli / 1000)}\u00a0${unit}`;
}

/** @param {Need} need */
export function needLabel({ amount, unit }) {
  return unit === 'pack' ? `${numbers.format(amount)}\u00a0${amount >= 2 ? 'paquets' : 'paquet'}` : amountLabel(amount * 1000, unit);
}

/** What was typed for a quantity: a whole number, or null when the field is empty, or why it is refused.
 * @param {string} raw @param {NeedUnit} unit @returns {{amount: number | null, refusal: string}} */
export function typedAmount(raw, unit) {
  const typed = raw.replace(/\s/g, ''), value = /^\d{1,9}$/.test(typed) ? Number(typed) : 0;
  if (!typed) return { amount: null, refusal: '' };
  return value >= 1 && value <= MOST[unit] ? { amount: value, refusal: '' }
    : { amount: null, refusal: `Indiquez un nombre entier, de 1 à ${numbers.format(MOST[unit])}\u00a0${{ pack: 'paquets', piece: 'pièces', g: 'g', ml: 'ml' }[unit]}.` };
}

/** @param {unknown} value @returns {value is NeedUnit} */
export function isNeedUnit(value) { return NEEDS.some(unit => unit === value); }

/** @param {unknown} value @param {NeedUnit} unit @returns {value is number} */
const allowed = (value, unit) => Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= MOST[unit];

/** A quantity read back from storage; nothing when it is not one. @param {unknown} value @returns {Need | undefined} */
export function readNeed(value) {
  return record(value) && isNeedUnit(value.unit) && allowed(value.amount, value.unit) ? { amount: value.amount, unit: value.unit } : undefined;
}

/** What the visitor said of a package, read back from storage. @param {unknown} value @returns {Holds | undefined} */
export function readHolds(value) {
  if (!record(value)) return undefined;
  /** @type {Holds} */
  const holds = {};
  for (const unit of UNITS) { const amount = value[unit]; if (allowed(amount, unit)) holds[unit] = amount; }
  return Object.keys(holds).length ? holds : undefined;
}
