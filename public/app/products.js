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
 * The words of a text, as they are compared: "Jus d'orange" gives "jus", "d" and "orange".
 * @param {string} text
 */
function words(text) {
  return normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/**
 * The departments that hold a match, in the order of the store, each with its matching products.
 * A product matches when every word of the query starts a word of its name or of the name of its
 * department: "the" finds "Thé vert", not "Sirop de menthe". An empty query matches everything: the
 * visitor walks along all the shelves.
 * @param {readonly Department[]} departments
 * @param {readonly Product[]} products
 * @param {string} query
 * @returns {Gondola[]}
 */
export function searchProducts(departments, products, query) {
  const asked = words(query);
  return departments.flatMap(department => {
    const found = products.filter(product => {
      if (product.department !== department.id) return false;
      const names = words(`${product.name} ${department.name}`);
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
 * What is said about a search: how many products, and for which words.
 * @param {number} count
 * @param {string} query
 */
export function resultLabel(count, query) {
  const products = count <= 0 ? "Aucun produit" : count === 1 ? "1 produit" : `${count} produits`;
  const asked = query.trim();
  return asked ? `${products} pour «\u00a0${asked}\u00a0»` : `${products} en rayon`;
}
