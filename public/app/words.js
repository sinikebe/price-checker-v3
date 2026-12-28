// @ts-check
/* What several views write the same way. No DOM here, so it can be tested with what uses it. */

/** @type {Record<import('./retailers.js').Channel, string>} */
export const modeName = { drive: 'Drive', delivery: 'Livraison' };
const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
/** @param {number} cents */
export const price = cents => euros.format(cents / 100);
/** @param {number} count @param {string} one @param {string} [many] */
export const some = (count, one, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
