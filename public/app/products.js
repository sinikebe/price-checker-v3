// @ts-check
// Public offer contract only. Extraction and merchant navigation belong to the extension.
import { productPage } from './retailers.js';
import { record, text } from './stores.js';
import { freshness } from './freshness.js';
/** @typedef {import('./stores.js').Store} Store */
/** `at` is when it was read, if it was not with the rest of the results: a later search showed it too.
 * @typedef {{ean: string, ean_options: string[], reference: string, name: string, brand: string, quantity: string, url: string, price: number | null, available: boolean, unit_price_label: string, at?: string}} Offer */
/** @typedef {{items: Offer[], partial: boolean, skipped: number, catalogue: boolean, observedAt: string, fromManual?: true}} Results */
/** How many products one search may give, all its pages together: more than that is no answer of the extension. */
export const MAX_RESULTS = 10000;
/** Whether a store showed products and none of them could be used: that says nothing of what it sells. @param {Results} result */
export const unreadable = ({ items, skipped }) => !items.length && skipped > 0;
/** @param {string} value */
const identity = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^carrefour\s+/, '').replace(/\bfrance\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** @param {unknown} value @returns {value is string} */
export function validEan(value) {
  if (typeof value !== 'string' || !/^(?:\d{8}|\d{12,14})$/.test(value) || /^0+$/.test(value)) return false;
  const digits = [...value].map(Number), check = digits.pop();
  return (10 - digits.reverse().reduce((s, d, i) => s + d * (i % 2 ? 1 : 3), 0) % 10) % 10 === check;
}
/** @param {import('./extension-probe.js').ExtensionInfo} extension @param {Store} store */
export function searchTarget(extension, store) {
  return extension.searchTargets?.find(t => t.adapter === store.brand && (t.channel === store.channel || (t.selection === 'session' && store.channel === 'drive')));
}
/** @param {unknown} value @param {Store} store @param {boolean} reuseManual @returns {Results} */
export function parseResults(value, store, reuseManual = false) {
  if (!record(value) || !record(value.context)) throw new Error('invalid_response');
  const c = value.context;
  if (c.channel !== store.channel || !text(c.name, 250)) throw new Error('wrong_store');
  const catalogue = store.brand === 'intermarche' && c.channel_verified === false && c.verified === true && c.identification === 'store_id' &&
    Array.isArray(c.catalogue_channels) && c.catalogue_channels.includes(store.channel) && c.catalogue_channels.every(x => ['drive','delivery'].includes(x));
  if (!catalogue && c.channel_verified !== true) throw new Error('context_unconfirmed');
  if (store.brand === 'carrefour') {
    if (store.identification !== 'name_address' || c.verified !== true || c.identification !== 'store_url' || !text(c.address,300) ||
        identity(c.name) !== identity(store.name) || identity(c.address) !== identity(store.address)) throw new Error('carrefour_selection');
  } else {
    if (c.store_key !== store.key || c.identification !== store.identification) throw new Error('wrong_store');
    if (store.identification === 'delivery_area') {
      if (!record(c.delivery_area) || !store.delivery_area || c.delivery_area.city !== store.delivery_area.city || c.delivery_area.postcode !== store.delivery_area.postcode) throw new Error('wrong_store');
    } else if (c.verified !== true) throw new Error('context_unconfirmed');
  }
  const now = Date.now(), offers = parseOffers(value, store);
  if (value.observed_at === undefined) return { ...offers, catalogue, observedAt: new Date(now).toISOString() };
  const at = value.observed_at;
  if (!reuseManual || !date(at) || Date.parse(at) > now || freshness(at, now).level !== 'today' ||
      !offers.items.some(offer => offer.available && offer.price !== null)) throw new Error('invalid_response');
  return { ...offers, catalogue, observedAt: at, fromManual: true };
}
/** @param {unknown} value @returns {value is string} */
const date = value => text(value,40) && !Number.isNaN(Date.parse(value));
/** Results that were kept, by the same rules; null when they cannot be read. @param {unknown} value @param {Store} store @returns {Results | null} */
export function readResults(value, store) {
  if (!record(value) || typeof value.catalogue !== 'boolean' || !date(value.observedAt)) return null;
  try { return {...parseOffers(value, store, value.observedAt),catalogue:value.catalogue,observedAt:value.observedAt}; } catch { return null; }
}
/** @param {Record<string, unknown>} value @param {Store} store @param {string} [kept] When kept results were read: only they may
 * date a price on its own. @returns {Pick<Results, 'items' | 'partial' | 'skipped'>} */
function parseOffers(value, store, kept) {
  if (!Array.isArray(value.items) || value.items.length > MAX_RESULTS || typeof value.partial !== 'boolean' || !Number.isSafeInteger(value.skipped) || Number(value.skipped) < 0) throw new Error('invalid_response');
  /** @type {Map<string, Offer>} */
  const items = new Map(); const conflicts = new Set(); let skipped = Number(value.skipped);
  for (const item of value.items) {
    if (!record(item)) { skipped++; continue; }
    const url = productPage(store.brand, item.url), ean = validEan(item.ean) ? item.ean : '';
    const reference = store.brand === 'auchan' && typeof item.reference === 'string' && /^C\d{1,15}$/.test(item.reference) ? item.reference : '';
    const options = item.ean_options === undefined ? [] : item.ean_options;
    if (!url || !text(item.name,250) || !text(item.brand,150,0) || !text(item.quantity,100,0) || !text(item.unit_price_label,100,0) ||
        (!ean && !reference) || !Array.isArray(options) || options.length > 30 || !options.every(validEan) || (ean && options.length) ||
        typeof item.available !== 'boolean' || (item.price !== null && (typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price <= 0 || item.price >= 10000)) ||
        (item.available && item.price === null) || (kept !== undefined && item.at !== undefined && !date(item.at))) { skipped++; continue; }
    const row = {ean,reference,ean_options:[...new Set(/** @type {string[]} */ (options))],name:item.name,brand:item.brand,quantity:item.quantity,url,
      price:item.available ? /** @type {number} */ (item.price) : null,available:item.available,unit_price_label:item.unit_price_label,
      ...(kept !== undefined && item.at !== undefined && item.at !== kept && {at:/** @type {string} */ (item.at)})};
    const key = ean ? ean.padStart(14,'0') : reference, prior = items.get(key);
    if (conflicts.has(key)) { skipped++; continue; }
    if (prior && JSON.stringify(prior) !== JSON.stringify(row)) { items.delete(key); conflicts.add(key); skipped += 2; }
    else if (!prior) items.set(key,row);
  }
  return {items:[...items.values()],partial:value.partial || skipped > Number(value.skipped),skipped};
}
