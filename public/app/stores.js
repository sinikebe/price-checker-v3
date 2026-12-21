// @ts-check
/* Searching stores and keeping the visitor's selection. No DOM and no storage here, so it can be tested on its own. */

/** @typedef {{ id: string, brand: string, name: string, city: string, postcode: string }} Store */

/** Where the selection is kept on the device. */
export const STORAGE_KEY = "price-checker.stores";

const MAX_SELECTED = 200;

/**
 * Lower case without accents, so "besancon" finds "Besançon".
 * @param {string} text
 */
export function normalize(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/**
 * The stores of one brand whose name, city or postcode contain every word of the query.
 * An empty query finds nothing: the visitor searches, the list is never dumped.
 * @param {readonly Store[]} stores
 * @param {string} brand
 * @param {string} query
 * @returns {Store[]}
 */
export function searchStores(stores, brand, query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return stores.filter(store => {
    if (store.brand !== brand) return false;
    const text = normalize(`${store.name} ${store.city} ${store.postcode}`);
    return words.every(word => text.includes(word));
  });
}

/**
 * The selection with this store added, or removed if it was already there.
 * @param {readonly Store[]} selection
 * @param {Store} store
 * @returns {Store[]}
 */
export function toggleStore(selection, store) {
  return selection.some(chosen => chosen.id === store.id)
    ? selection.filter(chosen => chosen.id !== store.id)
    : [...selection, store];
}

/**
 * @param {unknown} value
 * @returns {value is Store}
 */
function isStore(value) {
  if (!value || typeof value !== "object") return false;
  const store = /** @type {Record<string, unknown>} */ (value);
  return ["id", "brand", "name", "city", "postcode"].every(key => {
    const field = store[key];
    return typeof field === "string" && field.length > 0 && field.length <= 200;
  });
}

/**
 * The selection saved on the device. Anything unreadable, malformed or duplicated is dropped, never thrown.
 * @param {string | null} text
 * @returns {Store[]}
 */
export function parseSelection(text) {
  let value;
  try { value = JSON.parse(text ?? "[]"); } catch { return []; }
  if (!Array.isArray(value)) return [];
  /** @type {Store[]} */
  const selection = [];
  for (const item of value) {
    if (selection.length >= MAX_SELECTED) break;
    if (!isStore(item) || selection.some(chosen => chosen.id === item.id)) continue;
    selection.push({ id: item.id, brand: item.brand, name: item.name, city: item.city, postcode: item.postcode });
  }
  return selection;
}
