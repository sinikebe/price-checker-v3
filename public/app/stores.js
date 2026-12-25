// @ts-check
import { BRANDS } from './retailers.js';
/** @typedef {import('./retailers.js').Channel} Channel */
/** @typedef {{key: string, brand: string, channel: Channel, name: string, address: string,
 * distance_km: number | null, services: string[], identification: 'store_id' | 'name_address' | 'delivery_area',
 * distance_origin?: {label: string, precision: 'city'}, delivery_area?: {city: string, postcode: string},
 * searched_from: string}} Store */
/** @typedef {{kind: 'addresses', addresses: string[]} | {kind: 'stores', address: string, stores: Store[], partial: boolean, skipped: number}} Locations */
export const STORAGE_KEY = 'price-checker.stores';
export const PREFERENCES_KEY = 'price-checker.store-search';
export const MAX_SELECTED = 200;
/** The shortest address the extension accepts in a request: it refuses one with fewer characters. What it
 * sends back is only read: a shorter label is fine to show, but not to offer as a choice to send again. */
export const MIN_ADDRESS = 5;
/** @param {unknown} v @returns {v is Record<string, unknown>} */
export function record(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
/** @param {unknown} v @param {number} max @param {number} [min] @returns {v is string} */
export function text(v, max, min = 1) {
  return typeof v === 'string' && v.trim().length >= min && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
}
/** @param {Pick<Store, 'brand' | 'channel' | 'key'>} store */
export function storeId(store) { return JSON.stringify([store.brand, store.channel, store.key]); }
/** The retailer of a store, from what names it; empty when it cannot be read. @param {string} id */
export function brandOf(id) { try { const [brand] = JSON.parse(id); return typeof brand === 'string' ? brand : ''; } catch { return ''; } }
/** Where a store delivers, as it is kept with its prices; empty when it does not say. @param {Store} store */
export function areaOf({ delivery_area: area }) { return area ? `${area.postcode} ${area.city}` : ''; }
/** Validate and copy only public fields used by the app. No merchant-specific extraction here.
 * @param {unknown} value @param {string} brand @param {Channel} channel @param {string} from @returns {Store | null} */
export function parseStore(value, brand, channel, from) {
  if (!record(value) || !BRANDS.some(b => b.id === brand) || value.channel !== channel || !['drive', 'delivery'].includes(channel) ||
      !text(from, 250, MIN_ADDRESS) || !text(value.key, 1000) || !text(value.name, 250) || !text(value.address, 300) ||
      !Array.isArray(value.services) || value.services.length > 20 || !value.services.every(s => text(s, 150)) ||
      !['store_id', 'name_address', 'delivery_area'].includes(String(value.identification))) return null;
  const distance = value.distance_km;
  if (distance !== null && (typeof distance !== 'number' || !Number.isFinite(distance) || distance < 0 || distance > 1000)) return null;
  if (channel === 'drive' && (distance === null || value.identification === 'delivery_area')) return null;
  /** @type {Store} */
  const result = { key: value.key, brand, channel, name: value.name, address: value.address,
    distance_km: distance, services: [...new Set(/** @type {string[]} */ (value.services))],
    identification: /** @type {Store['identification']} */ (value.identification), searched_from: from };
  if (value.distance_origin !== undefined) {
    if (!record(value.distance_origin) || value.distance_origin.precision !== 'city' || !text(value.distance_origin.label, 250)) return null;
    result.distance_origin = { label: value.distance_origin.label, precision: 'city' };
  }
  if (value.identification === 'delivery_area') {
    if (!record(value.delivery_area) || !text(value.delivery_area.city, 100) || typeof value.delivery_area.postcode !== 'string' ||
        !/^\d{5}$/.test(value.delivery_area.postcode) || channel !== 'delivery' || distance !== null) return null;
    result.delivery_area = { city: value.delivery_area.city, postcode: value.delivery_area.postcode };
  } else if (value.delivery_area !== undefined) return null;
  return result;
}
/** Exclude conflicting identities instead of merging by display name.
 * @param {Store[]} stores */
function unique(stores) {
  const conflicts = new Set();
  /** @type {Map<string, Store>} */
  const byId = new Map();
  for (const store of stores) {
    const id = storeId(store), prior = byId.get(id);
    if (prior && JSON.stringify(prior) !== JSON.stringify(store)) conflicts.add(id);
    else byId.set(id, store);
  }
  return [...byId].filter(([id]) => !conflicts.has(id)).map(([, store]) => store);
}
/** @param {unknown} value @param {string} brand @param {Channel} channel @param {string} from @returns {Locations | null} */
export function parseLocations(value, brand, channel, from) {
  if (!record(value)) return null;
  try {
    const url = new URL(String(value.source_url));
    if (!BRANDS.some(b => b.id === brand && b.origin === url.origin) || url.username || url.password) return null;
  } catch { return null; }
  if (value.kind === 'addresses') {
    if (!Array.isArray(value.addresses) || value.addresses.length > 30 || !value.addresses.every(a => text(a, 250))) return null;
    return { kind: 'addresses', addresses: [...new Set(/** @type {string[]} */ (value.addresses))].filter(a => text(a, 250, MIN_ADDRESS)) };
  }
  if (value.kind !== 'stores' || !text(value.address, 250) || !Array.isArray(value.stores) || value.stores.length > 300 ||
      typeof value.partial !== 'boolean' || !Number.isSafeInteger(value.skipped) || Number(value.skipped) < 0) return null;
  const parsed = value.stores.map(s => parseStore(s, brand, channel, from)).filter(s => s !== null);
  const stores = unique(parsed).sort((a, b) => (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity) || a.name.localeCompare(b.name));
  const skipped = Number(value.skipped) + value.stores.length - stores.length;
  return { kind: 'stores', address: value.address, stores, partial: value.partial || skipped > 0, skipped };
}
/** @param {string | null} raw @returns {Store[]} */
export function parseSelection(raw) {
  try {
    const data = JSON.parse(raw ?? '[]');
    if (!Array.isArray(data)) return [];
    return unique(data.slice(0, 1000).map(v => record(v) && typeof v.searched_from === 'string' ? parseStore(v, String(v.brand), /** @type {Channel} */ (v.channel), v.searched_from) : null)
      .filter(s => s !== null)).slice(0, MAX_SELECTED);
  } catch { return []; }
}
/** @param {readonly Store[]} selection @param {Store} store */
export function toggleStore(selection, store) {
  return selection.some(s => storeId(s) === storeId(store))
    ? selection.filter(s => storeId(s) !== storeId(store))
    : selection.length >= MAX_SELECTED ? [...selection] : [...selection, store];
}
/** @param {readonly Store[]} stores @param {number} radius */
export function withinRadius(stores, radius) {
  return stores.filter(s => s.channel === 'delivery' || (s.distance_km !== null && s.distance_km <= radius));
}
/** How many results the chosen distance hides: drives beyond the radius that are not among the choices, which stay shown.
 * @param {readonly Store[]} results @param {number} radius @param {readonly Store[]} selection */
export function beyondRadius(results, radius, selection) {
  const within = withinRadius(results, radius);
  return results.filter(s => !within.includes(s) && !selection.some(c => storeId(c) === storeId(s))).length;
}
/** What the pane says about them. Only drives are filtered by distance, so it names them.
 * @param {number} count @param {number} radius */
export function beyondLabel(count, radius) {
  if (count <= 0) return '';
  const km = radius.toLocaleString('fr-FR');
  return count === 1 ? `1 résultat drive est au-delà de la distance maximale de ${km} km.`
    : `${count} résultats drive sont au-delà de la distance maximale de ${km} km.`;
}
/** @param {string | null} raw */
export function parsePreferences(raw) {
  try {
    const v = JSON.parse(raw ?? '{}');
    return { address: record(v) && text(v.address, 250, 0) ? v.address : '',
      radius: record(v) && typeof v.radius === 'number' && Number.isFinite(v.radius) && v.radius >= 1 && v.radius <= 100 ? v.radius : 5 };
  } catch { return { address: '', radius: 5 }; }
}
