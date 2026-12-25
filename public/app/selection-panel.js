// @ts-check
/* The bar at the bottom of the products page: how many references are ticked, which ones, at what prices,
 * the way to the basket and the way to start over. With nothing ticked, it says what the basket holds. On an article of the
 * basket, what is ticked is what the article holds. */
import { articleLabel, referenceLabel } from './basket.js';
import { el } from './dom.js';
import { referenceItem } from './reference-item.js';
import { selectionLabel } from './selection.js';
import { ignoreSecondTap } from './steps-view.js';

/** @typedef {import('./selection.js').Reference} Reference */

/** @param {{add: () => void, remove: (id: string) => void, clear: () => void, restore: () => void}} actions */
export function selectionPanel(actions) {
  /** @type {readonly Reference[]} */
  let shown = [];
  let tickable = true;
  /** What was last shown, to say it again when what can be ticked changes. @type {[readonly Reference[], boolean, string, number, boolean, string] | null} */
  let last = null;
  const count = el('p', {}), notice = el('p', { className: 'hint' });
  for (const status of [count, notice]) status.setAttribute('role', 'status');
  const list = el('ul', { id: 'selection-list', className: 'selection-list', hidden: true });
  // Said out loud: some screen readers stop announcing a list once its bullets are styled away.
  list.setAttribute('role', 'list');
  const toggle = el('button', { type: 'button', className: 'secondary' });
  toggle.setAttribute('aria-controls', list.id);
  const add = el('button', { type: 'button', className: 'primary', textContent: 'Ajouter au panier' });
  const clear = el('button', { type: 'button', className: 'secondary', textContent: 'Repartir de zéro' });
  const restore = el('button', { type: 'button', className: 'secondary', textContent: 'Rétablir' });
  const basket = el('a', { className: 'secondary', href: '/#panier', textContent: 'Voir le panier' });
  /** The ways out of an item of the shopping list: back to the list, on to the next item. */
  const ways = el('span', { className: 'ways', hidden: true });
  // Never hidden, only empty: a status has to be in the page already for its first words to be read out.
  const element = el('section', { className: 'selection', ariaLabel: 'Sélection' },
    el('div', { className: 'selection-bar' }, count, add, toggle, clear, restore, basket, ways), notice, list);

  // The bar is always in view: giving it the focus must not move the page behind it.
  /** @param {HTMLElement | null | undefined} target */
  const focus = target => target?.focus({ preventScroll: true });

  const draw = () => {
    if (list.hidden) return;
    // Prices may arrive while the visitor is in the list: they stay on the reference they were on.
    const on = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.reference : undefined;
    list.replaceChildren(...shown.map(row));
    if (on) focus([...list.querySelectorAll('button')].find(button => button.dataset.reference === on));
  };
  /** @param {boolean} open */
  const unfold = open => {
    list.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Masquer la sélection' : 'Voir la sélection';
    draw();
  };
  unfold(false);
  toggle.addEventListener('click', () => unfold(list.hidden));
  // The page may have stayed open for days: ages are worked out again when the visitor comes back to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });
  // The button that was used goes away: the focus moves to what comes next, never back to the top of the page.
  add.addEventListener('click', () => actions.add());
  clear.addEventListener('click', () => { actions.clear(); focus(restore); });
  restore.addEventListener('click', e => { ignoreSecondTap(e); actions.restore(); focus(toggle); });

  /** @param {Reference} reference */
  const row = reference => referenceItem(reference, () => {
    const at = shown.findIndex(r => r.id === reference.id);
    actions.remove(reference.id);
    focus(list.children[Math.min(at, list.children.length - 1)]?.querySelector('button') ?? restore);
  });

  // What sits at the bottom of the window hides what is behind it: the results keep the focus clear of it.
  const measure = () => document.documentElement.style.setProperty('--selection-h', `${element.offsetHeight}px`);
  new ResizeObserver(measure).observe(element);

  return {
    element,
    /** For what has to be brought clear of the bar right after it changed, without waiting for the next frame. */
    measure,
    /** Whether it stays in view, and not at the end of the page as on a low window or while an update is proposed. */
    inView: () => getComputedStyle(element).position !== 'static',
    /** @param {readonly HTMLElement[]} links Those of an item of the list, in the place of the way to the basket; none otherwise. */
    links(links) { ways.replaceChildren(...links); ways.hidden = !links.length; basket.hidden ||= !ways.hidden; },
    /** For after what was ticked went into the basket. */
    focusBasket() { focus(basket); },
    /** Whether there is something to tick: an item of the list without any product says nothing of ticking. @param {boolean} some */
    tickable(some) { if (some === tickable) return; tickable = some; if (last) this.show(...last); },
    /** @param {readonly Reference[]} selection @param {boolean} restorable @param {string} message @param {number} articles What the basket holds.
     * @param {boolean} added Whether what can be restored was just put into the basket.
     * @param {string} article The name of the article that the page is open on, if it is. */
    show(selection, restorable, message, articles, added, article) {
      shown = selection; last = [selection, restorable, message, articles, added, article];
      const idle = !selection.length && (!restorable || added), empty = idle && !articles && !message && !article;
      element.toggleAttribute('data-empty', empty);
      // A status is read out each time it is written: only when it says something new.
      // An item of the list says it with the words of its case.
      const item = !ways.hidden, ticked = item ? `${selection.length} coché${selection.length > 1 ? 's' : ''}` : referenceLabel(selection.length);
      const after = selection.length ? `\u00a0»\u00a0: ${ticked}` : tickable ? '\u00a0»\u00a0: rien de coché' : '\u00a0»';
      const label = item ? `«\u00a0${article}${after}`
        : article ? `« ${article} »\u00a0: ${selection.length ? ticked : 'rien de coché'}` : !idle ? selectionLabel(selection.length) : articles ? `Panier : ${articleLabel(articles)}` : '';
      // The name of an item gives way when the line is too short for both.
      if (count.textContent !== label) count.replaceChildren(...(item ? [el('span', { textContent: `«\u00a0${article}` }), after] : [label]));
      count.classList.toggle('one-line', item);
      if (notice.textContent !== message) notice.textContent = message;
      add.hidden = clear.hidden = !selection.length || !!article;
      toggle.hidden = !selection.length;
      restore.hidden = !restorable;
      restore.textContent = added ? 'Annuler l’ajout' : 'Rétablir';
      basket.hidden = !ways.hidden || (!article && (!!selection.length || !articles));
      if (selection.length) draw(); else unfold(false);
    },
  };
}
