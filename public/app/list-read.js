// @ts-check
/* What was read for each item of the list, one line each: how many products, in how many stores, and the way to the search
 * of its name. A plain list for now: the display of the results item by item takes its place. */
import { byProduct } from './by-product.js';
import { el, place } from './dom.js';
import { freshness } from './freshness.js';
import { itemResults } from './list-results.js';

/** @param {number} count @param {string} one */
const some = (count, one) => `${count} ${one}${count > 1 ? 's' : ''}`;

/** What is said of one item, never more than what is known.
 * @param {import('./list.js').Item} item @param {readonly import('./stores.js').Store[]} stores @param {import('./list-results.js').Kept} kept
 * @param {number} [now] */
export function readLine(item, stores, kept, now = Date.now()) {
  const { searches, shown } = itemResults(item, stores, kept);
  if (!shown.length) return 'Pas encore lu.';
  const { shared, alone } = byProduct(shown), products = shared.length + alone.reduce((sum, { products }) => sum + products.length, 0);
  const partly = shown.filter(({ read }) => read < searches).length, age = freshness(shown.map(({ result }) => result.observedAt).sort()[0], now);
  return [products ? some(products, 'produit') : 'Aucun produit', `${some(shown.length, 'magasin')} sur ${stores.length}`,
    partly && `incomplet dans ${some(partly, 'magasin')}`, age.level !== 'today' && `lu ${age.label}`].filter(Boolean).join(' · ');
}

export function listRead() {
  /** A line stays in the page, with the focus, until what it says changes. @type {Map<string, {said: string, node: HTMLElement}>} */
  let lines = new Map();
  const list = el('ul', {});
  list.setAttribute('role', 'list');
  const element = el('section', { className: 'list-read', hidden: true }, el('h2', { textContent: 'Ce qui a été lu' }),
    el('p', { className: 'shelves-status', textContent: 'Affichage provisoire. Le lien d’un article ouvre la recherche de son nom, sans la relancer.' }), list);
  return {
    element,
    /** @param {import('./list.js').List} items @param {readonly import('./stores.js').Store[]} stores @param {import('./list-results.js').Kept} kept */
    show(items, stores, kept) {
      element.hidden = !items.length || !stores.length || ![...kept.values()].some(shown => shown.length);
      const next = new Map(items.map(item => {
        const said = JSON.stringify([item.name, readLine(item, stores, kept)]), known = lines.get(item.id);
        if (known?.said === said) return [item.id, known];
        const node = el('li', {}, el('a', { href: `/produits?q=${encodeURIComponent(item.name)}` }, el('strong', { textContent: item.name }), el('span', { textContent: JSON.parse(said)[1] })));
        if (known?.node.contains(document.activeElement)) queueMicrotask(() => node.querySelector('a')?.focus({ preventScroll: true }));
        return [item.id, { said, node }];
      }));
      lines = next;
      place(list, [...next.values()].map(({ node }) => node));
    },
  };
}
