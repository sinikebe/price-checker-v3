// @ts-check
/* What the prices of the stores, one by one and split, are written with. */
import { articleAddress } from './basket.js';
import { packages } from './basket-article.js';
import { el } from './dom.js';
import { age, euros, modeName, shopLink } from './reference-item.js';
import { areaOf } from './stores.js';

/** @typedef {import('./totals.js').Line} Line */

/** Why an article is not counted. Only a search may solve the first three. */
const reasons = { unseen: 'aucun prix lu', area: 'prix lu pour une autre adresse de livraison', unavailable: 'indisponible',
  unit: 'vendu dans une autre unité que la quantité voulue', content: 'contenu à préciser dans l’article', unticked: 'prix lu dans un magasin décoché' };

/** @param {number} cents */
export const price = cents => euros.format(cents / 100);

/** Puts this in an element, unless it already holds the same: nothing is lost by a change that changes nothing.
 * @param {HTMLElement} element @param {...(Node | string)} children */
export function fill(element, ...children) {
  const next = /** @type {HTMLElement} */ (element.cloneNode(false));
  next.append(...children);
  if (!next.isEqualNode(element)) element.replaceChildren(...next.childNodes);
}

/** Whether an element can take the focus. What has just been hidden still has it for a moment.
 * @param {HTMLElement} element */
export const onScreen = element => element.getClientRects().length > 0;

/** @param {import('./totals.js').Total} total */
export const storeName = ({ store, catalogue }) => el('span', { className: 'total-store' }, el('strong', { textContent: store.name }), ' ',
  el('span', { className: `mode-badge mode-${store.channel}`, textContent: `${modeName[store.channel]} ${areaOf(store)}`.trim() }), ...(catalogue ? [' ', el('small', { textContent: 'mode à confirmer' })] : []));

/** What is bought, article by article. @param {readonly Line[]} lines
 * @param {(line: Line, at: number) => Node | string} [more] What else to say of each. */
export const boughtList = (lines, more = () => '') => el('ul', {}, ...lines.map((line, at) => {
  const { article, reference, seen, content } = line;
  return el('li', {}, el('strong', { textContent: article.name }), ' · ', shopLink(seen, reference.name, [reference.name, reference.quantity].filter(Boolean).join(', ')), '\u00a0: ',
    el(article.need ? 'span' : 'strong', { textContent: price(Math.round((seen.price ?? 0) * 100)) }), ' ', age(seen.at), ...(article.need && content ? [packages(article.need, content, seen)] : []), more(line, at));
}));

/** What is not counted, and why. @param {readonly (import('./totals.js').Missing | import('./split.js').Left)[]} missing */
export const missingList = missing => el('ul', {}, ...missing.map(({ article, why, seen }) => el('li', {}, why === 'unit' || why === 'content' || why === 'unticked' ? el('strong', { textContent: article.name })
  : el('a', { href: articleAddress(article), textContent: article.name, ariaLabel: `Chercher ${article.name}` }), `\u00a0: ${reasons[why]} `, seen ? age(seen.at) : '')));
