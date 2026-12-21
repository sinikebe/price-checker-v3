// @ts-check
/* Comparing what a visitor types with the names of the site. No DOM here, so it can be tested on its own. */

/**
 * Lower case, without accents, ligatures or curly apostrophes: "besancon" finds "Besançon", "oeufs" finds
 * "Œufs", and an apostrophe typed on a phone finds the one of a keyboard.
 * @param {string} text
 */
export function normalize(text) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/[\u2019\u02bc]/g, "'")
    .trim();
}
