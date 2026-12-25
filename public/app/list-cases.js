// @ts-check
/* The results of the shopping list, one case for each item as in the cart: what was read for it, what is ticked, and its
 * cheapest product as a link to its page in the shop. Touching the case opens the item on the search page. */
import { shopNames } from './by-product.js';
import { el, place } from './dom.js';
import { freshness } from './freshness.js';
import { itemSearches } from './list.js';
import { caseNote, caseOf, itemAddress } from './list-case.js';
import { searchKey } from './price-cache.js';
import { age, euros } from './reference-item.js';
import { storeId } from './stores.js';

/** @param {number} count @param {string} one */
const some = (count, one) => `${count} ${one}${count > 1 ? 's' : ''}`;

/** @param {(id: string) => void} addWord Opens an item where its words are written. */
export function listCases(addWord) {
  /** A case stays in the page, with the focus, until what it says changes. @type {Map<string, {said: string, node: HTMLElement}>} */
  let cases = new Map();
  const element = el('ul', { className: 'cases' });
  element.setAttribute('role', 'list');
  return {
    element,
    /** Gives the focus to the case of an item, which brings it into view. @param {string} id */
    focus(id) { cases.get(id)?.node.querySelector('a')?.focus(); },
    /** @param {import('./list.js').List} items @param {readonly import('./stores.js').Store[]} stores @param {import('./list-results.js').Kept} kept
     * @param {import('./basket.js').Basket} basket @param {string} now The search that is being read, as a cache names it, or empty.
     * @param {boolean} running Whether a search runs: what is still to read is on its way, and is not said to be missing. */
    show(items, stores, kept, basket, now, running) {
      const names = shopNames(stores);
      const next = new Map(items.map(item => {
        const seen = caseOf(item, stores, kept, basket), { low } = seen, note = caseNote(seen, stores.length);
        const searching = !!now && itemSearches(item).some(query => searchKey(query) === now);
        // The age is among what it says: it changes with the day.
        const old = low && freshness(low.at).level !== 'today' ? freshness(low.at).label : '';
        const partly = seen.unread > 0 && !running;
        const said = JSON.stringify([item.name, seen.products, seen.shops, partly, seen.ticked, searching, note, low && [low.offer.url, low.offer.price, low.offer.unit_price_label, storeId(low.store)], old]);
        const known = cases.get(item.id);
        if (known?.said === said) return [item.id, known];
        const open = el('a', { className: 'cart-item', href: itemAddress(item) }, el('span', { className: 'item-icon', ariaHidden: 'true', textContent: '📦' }),
          el('span', { className: 'item-name', textContent: item.name }),
          el('span', { className: 'item-quantity' }, ...(seen.products ? [some(seen.products, 'produit'), el('br'), some(seen.shops, 'magasin') + (partly ? ' · incomplet' : '')] : [])),
          el('span', { className: 'case-state', textContent: searching ? 'en cours…' : seen.ticked ? `✓ ${some(seen.ticked, 'coché')}` : '' }));
        /** @type {HTMLElement} */
        let foot;
        if (low) {
          foot = el('a', { className: 'case-low', href: low.offer.url, target: '_blank', rel: 'noopener noreferrer' }, el('strong', { textContent: euros.format(low.offer.price ?? 0) }),
            ...(low.offer.unit_price_label ? [el('span', { textContent: low.offer.unit_price_label })] : []), el('span', { textContent: names.get(storeId(low.store))?.name ?? low.store.name }), ...(old ? [age(low.at)] : []));
          foot.ariaLabel = `${[...foot.children].map(part => part.textContent).join(', ')}\u00a0: fiche du produit le moins cher pour ${item.name}`;
        } else if (note) foot = el('p', { className: 'case-none', textContent: note });
        else {
          foot = el('button', { type: 'button', className: 'case-none', textContent: 'Aucun produit. Ajouter un mot-clé' });
          foot.addEventListener('click', () => addWord(item.id));
        }
        const node = el('li', {}, open, foot);
        node.dataset.item = item.id;
        node.toggleAttribute('data-ticked', !!seen.ticked);
        node.toggleAttribute('data-empty', !seen.products);
        node.toggleAttribute('data-now', searching);
        if (known?.node.contains(document.activeElement)) {
          const second = known.node.lastElementChild === document.activeElement;
          queueMicrotask(() => /** @type {HTMLElement} */ (second ? foot : open).focus({ preventScroll: true }));
        }
        return [item.id, { said, node }];
      }));
      cases = next;
      place(element, [...next.values()].map(({ node }) => node));
    },
  };
}
