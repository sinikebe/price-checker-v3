// @ts-check
/** The format of the index of Open Food Facts records: the `v` of its files, and the number in the name of the archive
 * that is made (scripts/off-index.mjs) and that the build takes (scripts/off-archive.mjs). A site only ever reads the format it was written for. */
export const OFF_FORMAT = 1;

/** What 100 g of a product hold, in grams, in one character each: these steps, always the one above, so that a product never passes for
 * holding less than it does. Fine where people compare, coarse beyond. */
const SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** @param {number} from @param {number} to @param {number} by */
const steps = (from, to, by) => Array.from({ length: Math.round((to - from) / by) + 1 }, (_, at) => Math.round((from + at * by) * 10) / 10);
const COARSE = [...steps(0, 10, 0.5), ...steps(11, 30, 1), ...steps(35, 100, 5)], FINE = [...steps(0, 3, 0.1), ...steps(3.5, 10, 0.5), ...steps(20, 100, 10)];
/** The columns of a part that say what a product holds. An index made before they were added has none of them. */
export const HELD = /** @type {const} */ ({ sugar: { column: 'u', steps: COARSE }, salt: { column: 'o', steps: FINE }, fat: { column: 'f', steps: COARSE } });
/** And those of its ingredients: how many additives, up to nine, palm oil (`y`, or `n` without), and who may eat it (`v` vegan, `g` vegetarian and
 * not vegan, `m` vegetarian and maybe vegan, `n` neither). */
export const MADE_OF = /** @type {const} */ ({ additives: 'a', palm: 'p', diet: 'w' });
/** @param {number} grams @param {readonly number[]} scale @returns {string} `-` for what is no share of 100 g. */
export function gramsSign(grams, scale) {
  return grams >= 0 && grams <= 100 ? SIGNS[scale.findIndex(step => step >= grams - 1e-6)] ?? '-' : '-';
}
/** @param {string | undefined} sign @param {readonly number[]} scale @returns {number | undefined} */
export const signGrams = (sign, scale) => (sign ? scale[SIGNS.indexOf(sign)] : undefined);
