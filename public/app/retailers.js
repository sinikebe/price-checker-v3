// @ts-check
// Public names and origins only. Capabilities come from the installed extension.
/** @typedef {{id: string, name: string, origin: string}} Brand */
/** @type {readonly Brand[]} */
export const BRANDS = [
  { id: 'carrefour', name: 'Carrefour', origin: 'https://www.carrefour.fr' },
  { id: 'auchan', name: 'Auchan', origin: 'https://www.auchan.fr' },
  { id: 'intermarche', name: 'Intermarché', origin: 'https://www.intermarche.com' },
  { id: 'coursesu', name: 'U', origin: 'https://www.coursesu.com' },
];
/** The address of a product's page on the site of its retailer; empty for any other address.
 * @param {string} brand @param {unknown} raw */
export function productPage(brand, raw) {
  const origin = BRANDS.find(b => b.id === brand)?.origin;
  if (typeof raw !== 'string') return '';
  try {
    const url = new URL(raw);
    // A blob: address has the origin of the page that made it.
    return url.protocol === 'https:' && url.origin === origin && !url.username && !url.password && !url.hash && url.href.length <= 2000 ? url.href : '';
  } catch { return ''; }
}
/** @typedef {'drive' | 'delivery'} Channel */
/** @typedef {{adapter: string, channel: Channel, city: boolean}} LocatorTarget */
/** @param {unknown} value @returns {LocatorTarget[]} */
export function locatorTargets(value) {
  if (!value || typeof value !== 'object') return [];
  const data = /** @type {{version?: unknown, targets?: unknown}} */ (value);
  if (data.version !== 1 || !Array.isArray(data.targets) || data.targets.length > 32) return [];
  /** @type {LocatorTarget[]} */
  const targets = [];
  for (const row of data.targets) {
    if (!row || typeof row !== 'object' || !BRANDS.some(b => b.id === row.adapter && b.origin === row.site_origin) ||
        !['drive', 'delivery'].includes(row.channel) || targets.some(t => t.adapter === row.adapter && t.channel === row.channel)) continue;
    targets.push({ adapter: row.adapter, channel: row.channel, city: row.location_precision === 'city' });
  }
  return targets;
}

/** @typedef {{adapter: string, channel: Channel | 'session', selection: 'saved_store' | 'session'}} SearchTarget */
/** @param {unknown} value @returns {SearchTarget[]} */
export function searchTargets(value) {
  if (!value || typeof value !== 'object') return [];
  const data = /** @type {{version?: unknown, targets?: unknown}} */ (value);
  if (data.version !== 1 || !Array.isArray(data.targets) || data.targets.length > 32) return [];
  /** @type {SearchTarget[]} */
  const targets = [];
  for (const row of data.targets) {
    if (!row || typeof row !== 'object' || !BRANDS.some(b => b.id === row.adapter && b.origin === row.product_origin)) continue;
    const saved = row.selection === 'saved_store' && ['drive', 'delivery'].includes(row.channel);
    const session = row.adapter === 'carrefour' && row.channel === 'session' && row.store_key === 'session';
    if ((!saved && !session) || targets.some(t => t.adapter === row.adapter && t.channel === row.channel)) continue;
    targets.push({ adapter: row.adapter, channel: row.channel, selection: saved ? 'saved_store' : 'session' });
  }
  return targets;
}
