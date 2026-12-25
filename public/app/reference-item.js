// @ts-check
/* One reference in a list, the same in the selection and in the basket: what it is, and each price read for
 * it with what it holds for and how old it is. */
import { el } from './dom.js';
import { freshness } from './freshness.js';
import { sortedPrices } from './selection.js';

/** @typedef {import('./selection.js').Reference} Reference */

export const modeName = { drive: 'Drive', delivery: 'Livraison' };
export const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

/** How old a price is: a colour, and the same thing in words.
 * @param {string} at */
export function age(at) {
  const { level, label } = freshness(at);
  const mark = el('span', { className: 'fresh', textContent: label, title: `Prix lu le ${new Date(at).toLocaleString('fr-FR')}` });
  mark.dataset.level = level;
  return mark;
}

/** Words that open the page of the product at the store of a price, when it is known.
 * @param {import('./selection.js').SeenPrice} seen @param {string} name The product. @param {string} words */
export const shopLink = (seen, name, words) => (seen.url
  ? el('a', { className: 'shop-link', href: seen.url, target: '_blank', rel: 'noopener noreferrer', title: `Voir « ${name} » chez ${seen.name}`, textContent: words }) : words);

/** What a price holds for: its store, its mode and, for a delivery, its destination.
 * @param {import('./selection.js').SeenPrice} p */
const place = p => `${p.name} · ${modeName[p.channel]}${p.area ? ' ' + p.area : ''}`;

/** @param {Reference} reference @param {() => void} remove
 * @param {{content: HTMLElement, packages: (seen: import('./selection.js').SeenPrice) => Node | string}} [wanted] For a
 * quantity wanted: what a package holds, and what each price comes to. */
export function referenceItem(reference, remove, wanted) {
  const button = el('button', { type: 'button', className: 'secondary', textContent: 'Retirer', ariaLabel: `Retirer ${reference.name}` });
  button.dataset.reference = reference.id;
  button.addEventListener('click', remove);
  return el('li', {},
    el('div', {}, el('strong', { textContent: reference.name }), ' ',
      el('span', { className: 'hint', textContent: [reference.brand, reference.quantity].filter(Boolean).join(' · ') }), wanted?.content ?? '',
      ...sortedPrices(reference).map(p => el('p', {}, shopLink(p, reference.name, place(p)), `${p.catalogue ? ' (mode à confirmer)' : ''}\u00a0: `,
        el('strong', { textContent: p.price === null ? 'indisponible' : euros.format(p.price) }), p.unit ? ` · ${p.unit} ` : ' ', age(p.at), wanted?.packages(p) ?? ''))),
    button);
}
