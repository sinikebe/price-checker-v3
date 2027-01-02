// @ts-check
/* A name of a product, or what the visitor wrote, cut into the words that are compared. No DOM and no storage here, so it can be
 * tested on its own. */
import { normalize } from './text.js';

/** A word of a name. `fold` is what it is compared by; `own` keeps its accents, so that « pâté » is not « pâtes » when both
 * were written with theirs; `many` says that it was a plural. A sign that cuts the name (a comma, a bracket, a dash) is there
 * too, with nothing to compare. @typedef {{fold: string, own: string, many: boolean}} Word */

/** A name cut into words and signs, without its amounts, and without its numbers unless they are what is looked for (« 1664 »).
 * @param {string} text @param {boolean} [digits] @returns {Word[]} */
export function wordsOf(text, digits) {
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

/** @param {Word} a @param {Word} b */
export const same = (a, b) => a.fold === b.fold && (a.own === b.own || a.own === a.fold || b.own === b.fold);

/** « sans », as words are compared: without its last letter, like a plural. « San Pellegrino » had none to lose. @param {Word | undefined} word */
const isWithout = word => word?.fold === 'san' && word.many;
/** What « sans » takes with what it is made of: « sans huile de palme », « sans sirop de glucose ». Not any word: a « terrine sans conservateur de
 * canard » is duck. */
const OF = new Set(['huile', 'graisse', 'matiere', 'sirop', 'farine', 'trace', 'proteine', 'gelatine', 'ajout']);
/** What « zéro » says is not there. Not any word: a « soda zéro citron » is lemon. */
const ZERO = new Set(['sucre', 'sel', 'alcool', 'gra', 'calorie', 'additif', 'colorant', 'conservateur', 'nitrite', 'gluten', 'lactose', 'cafeine']);
/**
 * Finds these words in a name, the words of one next to each other. « sans sucre » has no sugar: what a name says is not there
 * does not count, unless « sans » was written too. Accents count when both sides have them, like everywhere.
 * @param {readonly string[]} banned @returns {((name: string) => boolean) | null} Null when there is nothing to look for.
 */
export function banning(banned) {
  const looked = banned.map(one => wordsOf(one, true).filter(word => word.fold)).filter(words => words.length);
  if (!looked.length) return null;
  return name => {
    const words = wordsOf(name, true).filter(word => word.fold);
    /** @param {number} at @returns {boolean} Whether the name says that this word is not there. */
    const without = at => {
      // « sans sel ni sucre ».
      for (let tie = words[at - 1]?.fold; tie === 'ni' || ((tie === 'de' || tie === 'd') && OF.has(words[at - 2]?.fold ?? '')); tie = words[at - 1]?.fold) at -= 2;
      return isWithout(words[at - 1]) || (words[at - 1]?.fold === 'zero' && ZERO.has(words[at]?.fold ?? ''));
    };
    return looked.some(wanted => words.some((_, at) => wanted.every((word, i) => { const one = words[at + i]; return !!one && same(one, word); }) && !without(at)));
  };
}
