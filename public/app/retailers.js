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
    const session = row.adapter === 'carrefour' && row.channel === 'session' && row.store_key === 'session' && row.selection === undefined;
    if ((!saved && !session) || targets.some(t => t.adapter === row.adapter && t.channel === row.channel)) continue;
    targets.push({ adapter: row.adapter, channel: row.channel, selection: saved ? 'saved_store' : 'session' });
  }
  return targets;
}
