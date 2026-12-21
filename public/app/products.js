// @ts-check
/* Searching products and arranging what is found by department. No DOM here, so it can be tested on its own. */
import { normalize } from "./text.js";

/** @typedef {{ id: string, name: string }} Department */
/** @typedef {{ id: string, department: string, icon: string, name: string, packaging: string }} Product */
/**
 * What one gondola holds: a department and those of its products that were found.
 * @typedef {{ department: Department, products: Product[] }} Gondola
 */

/**
 * The words of a text, as they are compared: "Jus d'orange" gives "jus", "d" and "orange". A final "s"
 * or "x" is left out, so "baguettes" finds "Baguette" and "eaux" finds "Eau".
 * @param {string} text
 */
function words(text) {
  return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map(word => (word.length > 3 ? word.replace(/[sx]$/, "") : word));
}

/**
 * The departments that hold a match, in the order of the store, each with its matching products.
 * A product matches when every word of the query starts a word of its name or of the name of its
 * department: "the" finds "Thé vert", not "Sirop de menthe". The linking words of a department, like
 * "et", are not what it is looked up by. An empty query matches everything: the visitor walks along all
 * the shelves. A query that holds no word, like "?", names no product.
 * @param {readonly Department[]} departments
 * @param {readonly Product[]} products
 * @param {string} query
 * @returns {Gondola[]}
 */
export function searchProducts(departments, products, query) {
  const asked = words(query);
  if (!asked.length && query.trim()) return [];
  return departments.flatMap(department => {
    const departmentWords = words(department.name).filter(word => word.length > 2);
    const found = products.filter(product => {
      if (product.department !== department.id) return false;
      const names = [...words(product.name), ...departmentWords];
      return asked.every(word => names.some(name => name.startsWith(word)));
    });
    return found.length ? [{ department, products: found }] : [];
  });
}

/**
 * How many products the gondolas hold in all.
 * @param {readonly Gondola[]} gondolas
 */
export function countProducts(gondolas) {
  return gondolas.reduce((count, gondola) => count + gondola.products.length, 0);
}

/**
 * What is said about a search: how many products, and for which words. Without a search, the whole
 * catalogue is on the shelves, and it is an example one.
 * @param {number} count
 * @param {string} query
 */
export function resultLabel(count, query) {
  const products = count <= 0 ? "Aucun produit" : count === 1 ? "1 produit" : `${count} produits`;
  const asked = query.trim();
  return asked ? `${products} pour «\u00a0${asked}\u00a0»` : `${products} d'exemple en rayon`;
}
