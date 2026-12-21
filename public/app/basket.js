// @ts-check
/* What is said about a basket. No DOM here, so it can be tested on its own. */

/**
 * How many articles a basket holds, as written on the cart.
 * @param {number} count
 */
export function articleLabel(count) {
  if (count <= 0) return "vide";
  return count === 1 ? "1 article" : `${count} articles`;
}
