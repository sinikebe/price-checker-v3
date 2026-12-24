// @ts-check
/* What the basket costs in each chosen store, shown while looking into the cart: on both sides of it, as price signs
 * standing there, or above its articles when the window leaves no room beside it. */
import { packages } from './basket-article.js';
import { el } from './dom.js';
import { age, euros, modeName } from './reference-item.js';
import { areaOf, storeId } from './stores.js';
import { basketTotals, coverageLabel, unseen } from './totals.js';

/** @typedef {import('./totals.js').Total} Total */

/** Above the articles, how many stores show before the visitor asks for the others: the articles stay in view. */
const FIRST = 3;

/** Why an article is not counted. Only a search may solve the first three. */
const reasons = { unseen: 'aucun prix lu', area: 'prix lu pour une autre adresse de livraison', unavailable: 'indisponible',
  unit: 'vendu dans une autre unité que la quantité voulue', content: 'contenu à préciser dans l’article' };

/** @param {number} cents */
const price = cents => euros.format(cents / 100);

/** Puts this in an element, unless it already holds the same: nothing is lost by a change that changes nothing.
 * @param {HTMLElement} element @param {...(Node | string)} children */
function fill(element, ...children) {
  const next = /** @type {HTMLElement} */ (element.cloneNode(false));
  next.append(...children);
  if (!next.isEqualNode(element)) element.replaceChildren(...next.childNodes);
}

/** Whether an element can take the focus. What has just been hidden still has it for a moment.
 * @param {HTMLElement} element */
const onScreen = element => element.getClientRects().length > 0;

/** What is counted, article by article, then what is not and why. @param {Total} total */
function detail({ lines, missing }) {
  const bought = lines.map(({ article, reference, seen, content }) => el('li', {}, el('strong', { textContent: article.name }), ` · ${[reference.name, reference.quantity].filter(Boolean).join(', ')}\u00a0: `,
    el(article.need ? 'span' : 'strong', { textContent: price(Math.round((seen.price ?? 0) * 100)) }), ' ', age(seen.at), ...(article.need && content ? [packages(article.need, content, seen)] : [])));
  const left = missing.map(({ article: { name }, why, seen }) => el('li', {}, why === 'unit' || why === 'content' ? el('strong', { textContent: name })
    : el('a', { href: `/produits?q=${encodeURIComponent(name)}`, textContent: name, ariaLabel: `Chercher ${name}` }), `\u00a0: ${reasons[why]} `, seen ? age(seen.at) : ''));
  return [...(bought.length ? [el('ul', {}, ...bought)] : []), ...(left.length ? [el('p', { textContent: 'Non comptés\u00a0:' }), el('ul', {}, ...left)] : [])];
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
      const { store, lines, missing } = total, nothing = unseen(total), body = nothing ? bare : details;
      const name = el('span', { className: 'total-store' }, el('strong', { textContent: store.name }), ' ',
        el('span', { className: `mode-badge mode-${store.channel}`, textContent: `${modeName[store.channel]} ${areaOf(store)}`.trim() }), ...(total.catalogue ? [' ', el('small', { textContent: 'mode à confirmer' })] : []));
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
  const title = el('h3', { id: 'totals-title', textContent: 'Prix par magasin', tabIndex: -1 }), [hint, terms] = [el('p', { className: 'hint' }), el('p', { className: 'hint terms' })];
  const choose = el('button', { type: 'button', className: 'secondary', textContent: 'Choisir mes magasins' });
  choose.dataset.openSettings = '';
  const [left, right] = [el('ol', { id: 'totals-list' }), el('ol', {})];
  // Said out loud: some screen readers stop announcing a list once its numbers are styled away.
  for (const list of [left, right]) list.setAttribute('role', 'list');
  const others = el('button', { type: 'button', className: 'secondary' });
  others.setAttribute('aria-controls', left.id);
  const element = el('section', { className: 'totals', hidden: true }, el('div', { className: 'totals-head' }, title, hint, choose), terms, el('div', { className: 'totals-side left' }, left, others), el('div', { className: 'totals-side right' }, right));
  element.setAttribute('aria-labelledby', title.id);

  /** Each store shown, by identity, in order. @type {Map<string, ReturnType<typeof entry>>} */
  let entries = new Map();
  let beside = false, all = false, choosing = false;
  /** What to know to read the totals: how they are shown, and what they stand for. */
  let notes = ['', ''];

  const arrange = () => {
    const items = [...entries.values()].map(({ element }) => element), folds = !beside && items.length > FIRST + 1;
    const half = beside ? Math.ceil(items.length / 2) : items.length;
    items.forEach((item, at) => { item.hidden = folds && !all && at >= FIRST; });
    for (const [list, its] of /** @type {const} */ ([[left, items.slice(0, half)], [right, items.slice(half)]])) {
      if (list.children.length !== its.length || its.some((item, at) => item !== list.children[at])) list.replaceChildren(...its);
    }
    // Both sides start with a few words, so that their first signs stand at the same height.
    const both = beside && items.length > 1;
    hint.textContent = both ? notes[0] : notes.join(' ').trim();
    terms.textContent = both ? notes[1] : '';
    terms.hidden = !both;
    others.hidden = !folds;
    others.textContent = all ? 'Voir moins de magasins' : `Voir les ${items.length - FIRST} autres magasins`;
    others.setAttribute('aria-expanded', String(all));
  };
  /** Changes what is shown and leaves the focus where it was, or as near as can be. @param {() => void} change */
  const keeping = change => {
    const active = element.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null, its = active?.closest('.total');
    change();
    if (!active) return;
    for (const next of [active, /** @type {HTMLElement | null | undefined} */ (its?.querySelector('summary, a')), title, otherwise]) {
      if (!next || !onScreen(next)) continue;
      next.focus({ preventScroll: true });
      return;
    }
  };
  others.addEventListener('click', () => {
    all = !all;
    arrange();
    // On to the first of those that appear: the button is now after the last one.
    if (all) /** @type {HTMLElement | null | undefined} */ (left.children[FIRST]?.querySelector('summary, a'))?.focus({ preventScroll: true });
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
        notes = !totals.length ? ['Choisissez vos magasins pour savoir ce que coûte votre panier dans chacun.', '']
          : [`${totals.length > 1 ? 'Triés par nombre d’articles, puis par prix. ' : ''}Âge du prix le plus ancien.`,
            `Hors frais de livraison, minimum de commande et fidélité.${basket.some(article => !article.need) ? ' Sans quantité voulue, un contenant, petit ou grand.' : ''}`];
        arrange();
        element.hidden = !basket.length;
        choose.hidden = !!totals.length;
      });
    },
    /** @param {number} room What is free on each side of the cart, in pixels. @param {boolean} enough Whether they can stand there. */
    place(room, enough) {
      element.style.setProperty('--room', `${room}px`);
      if (enough !== beside) keeping(() => { beside = enough; element.toggleAttribute('data-beside', beside); arrange(); });
    },
  };
}
