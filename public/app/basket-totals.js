// @ts-check
/* What the basket costs, shown while looking into the cart: in each chosen store on its left, split over them on its
 * right, as price signs standing there, or both above its articles when the window leaves no room beside it. */
import { boughtList, fill, missingList, onScreen, price, storeName } from './basket-lines.js';
import { splitPanel } from './basket-split.js';
import { el } from './dom.js';
import { age } from './reference-item.js';
import { storeId } from './stores.js';
import { basketTotals, coverageLabel, unseen } from './totals.js';

/** @typedef {import('./totals.js').Total} Total */

/** Above the articles, how many stores show before the visitor asks for the others: the articles stay in view. */
const FIRST = 3;

/** What is counted, article by article, then what is not and why. @param {Total} total */
function detail({ lines, missing }) {
  return [...(lines.length ? [boughtList(lines)] : []), ...(missing.length ? [el('p', { textContent: 'Non comptés\u00a0:' }), missingList(missing)] : [])];
}

/** One store. It stays the same element from one basket to the next, so that it stays unfolded. */
function entry() {
  const summary = el('summary', {}), more = el('div', { className: 'total-detail' }), details = el('details', {}, summary, more), bare = el('div', {}), element = el('li', { className: 'total' });
  /** @type {Total | null} */
  let shown = null;
  // Worked out when it is unfolded only: twenty stores may have a hundred articles each.
  const draw = () => { if (shown && details.open) fill(more, ...detail(shown)); };
  details.addEventListener('toggle', draw);
  return {
    element,
    /** @param {Total} total */
    show(total) {
      shown = total;
      const { lines, missing } = total, nothing = unseen(total), body = nothing ? bare : details, name = storeName(total);
      if (nothing) fill(bare, name, el('p', {}, 'Aucun prix lu. ', el('a', { href: '/produits', textContent: 'Rechercher', ariaLabel: 'Rechercher des produits' })));
      else fill(summary, name, ' ',
        el('span', { className: 'total-price' }, ...(lines.length ? [total.about ? 'environ ' : '', el('strong', { textContent: price(total.cents) }), ...(missing.length ? [' partiel'] : [])] : ['Aucun total'])), ' ',
        el('span', { className: 'total-cover' }, el('span', { textContent: coverageLabel(total) }), ' ', total.oldest ? age(total.oldest) : ''));
      element.dataset.covers = !lines.length ? 'none' : missing.length ? 'part' : 'all';
      if (element.firstChild !== body) element.replaceChildren(body);
      draw();
    },
  };
}

/** @param {HTMLElement} otherwise What takes the focus when what had it is gone with the rest. */
export function totalsPanel(otherwise) {
  const title = el('h3', { id: 'totals-title', textContent: 'Prix par magasin', tabIndex: -1 }), hint = el('p', { className: 'hint' });
  const choose = el('button', { type: 'button', className: 'secondary', textContent: 'Choisir mes magasins' });
  choose.dataset.openSettings = '';
  const list = el('ol', { id: 'totals-list' });
  // Said out loud: some screen readers stop announcing a list once its numbers are styled away.
  list.setAttribute('role', 'list');
  const others = el('button', { type: 'button', className: 'secondary' });
  others.setAttribute('aria-controls', list.id);
  const split = splitPanel(change => keeping(change));
  const side = el('section', { className: 'totals-side left' }, el('div', { className: 'totals-head' }, title, hint, choose), el('div', { className: 'totals-scroll' }, list, others));
  const element = el('div', { className: 'totals', hidden: true }, side, split.element);
  side.setAttribute('aria-labelledby', title.id);

  /** Each store shown, by identity, in order. @type {Map<string, ReturnType<typeof entry>>} */
  let entries = new Map();
  let beside = false, all = false, choosing = false;

  const arrange = () => {
    const items = [...entries.values()].map(({ element }) => element), folds = !beside && items.length > FIRST + 1;
    items.forEach((item, at) => { item.hidden = folds && !all && at >= FIRST; });
    if (list.children.length !== items.length || items.some((item, at) => item !== list.children[at])) list.replaceChildren(...items);
    others.hidden = !folds;
    others.textContent = all ? 'Voir moins de magasins' : `Voir les ${items.length - FIRST} autres magasins`;
    others.setAttribute('aria-expanded', String(all));
  };
  /** Changes what is shown and leaves the focus where it was, or as near as can be. @param {() => void} change */
  const keeping = change => {
    const active = element.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null, its = active?.closest('.total');
    change();
    if (!active) return;
    for (const next of [active, .../** @type {HTMLElement[]} */ ([...its?.querySelectorAll('summary, a, input') ?? []]), title, otherwise]) {
      if (!onScreen(next)) continue;
      next.focus({ preventScroll: true });
      return;
    }
  };
  others.addEventListener('click', () => {
    all = !all;
    arrange();
    // On to the first of those that appear: the button is now after the last one.
    if (all) /** @type {HTMLElement | null | undefined} */ (list.children[FIRST]?.querySelector('summary, a'))?.focus({ preventScroll: true });
    else others.scrollIntoView({ block: 'nearest' });
  });
  // Once a store is chosen, the button that opened the settings is gone when they close.
  choose.addEventListener('click', () => { choosing = true; });
  document.addEventListener('close', () => {
    if (choosing && !onScreen(choose)) title.focus({ preventScroll: true });
    choosing = false;
  }, true);

  return {
    element,
    /** @param {import('./basket.js').Basket} basket @param {readonly import('./stores.js').Store[]} stores */
    show(basket, stores) {
      keeping(() => {
        const totals = basket.length ? basketTotals(basket, stores) : [], before = entries;
        entries = new Map(totals.map(total => {
          const id = storeId(total.store), one = before.get(id) ?? entry();
          one.show(total);
          return [id, one];
        }));
        hint.textContent = !totals.length ? 'Choisissez vos magasins pour savoir ce que coûte votre panier dans chacun.'
          : `${totals.length > 1 ? 'Triés par nombre d’articles, puis par prix. ' : ''}Âge du prix le plus ancien. Hors frais de livraison, minimum de commande et fidélité.${basket.some(article => !article.need) ? ' Sans quantité voulue, un contenant, petit ou grand.' : ''}`;
        arrange();
        split.show(basket, totals);
        element.hidden = !basket.length;
        choose.hidden = !!totals.length;
      });
    },
    /** @param {number} room What is free on each side of the cart, in pixels. @param {boolean} enough Whether they can stand there. */
    place(room, enough) {
      element.style.setProperty('--room', `${room}px`);
      if (enough !== beside) keeping(() => { beside = enough; element.toggleAttribute('data-beside', beside); arrange(); split.place(beside); });
    },
  };
}
