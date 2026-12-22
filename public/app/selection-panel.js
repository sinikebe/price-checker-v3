// @ts-check
/* The bar at the bottom of the products page: how many references are ticked, which ones, at what prices,
 * and the way to start over. */
import { el } from './dom.js';
import { freshness } from './freshness.js';
import { selectionLabel, sortedPrices } from './selection.js';

/** @typedef {import('./selection.js').Reference} Reference */

const mode = { drive: 'Drive', delivery: 'Livraison' };
const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

/** How old a price is: a colour, and the same thing in words.
 * @param {string} at */
function age(at) {
  const { level, label } = freshness(at);
  const mark = el('span', { className: 'fresh', textContent: label, title: `Prix lu le ${new Date(at).toLocaleString('fr-FR')}` });
  mark.dataset.level = level;
  return mark;
}

/** @param {{remove: (id: string) => void, clear: () => void, restore: () => void}} actions */
export function selectionPanel(actions) {
  const count = el('p', {}), notice = el('p', { className: 'hint' });
  for (const status of [count, notice]) status.setAttribute('role', 'status');
  const list = el('ul', { id: 'selection-list', className: 'selection-list', hidden: true });
  // Said out loud: some screen readers stop announcing a list once its bullets are styled away.
  list.setAttribute('role', 'list');
  const toggle = el('button', { type: 'button', className: 'secondary' });
  toggle.setAttribute('aria-controls', list.id);
  const clear = el('button', { type: 'button', className: 'secondary', textContent: 'Repartir de zéro' });
  const restore = el('button', { type: 'button', className: 'secondary', textContent: 'Rétablir' });
  const element = el('section', { className: 'selection', ariaLabel: 'Sélection', hidden: true },
    el('div', { className: 'selection-bar' }, count, toggle, clear, restore), notice, list);

  /** @param {boolean} open */
  const unfold = open => {
    list.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Masquer la sélection' : 'Voir la sélection';
  };
  unfold(false);
  toggle.addEventListener('click', () => unfold(list.hidden));
  // The button that was used goes away: the focus moves to what comes next, never back to the top of the page.
  clear.addEventListener('click', () => { actions.clear(); restore.focus(); });
  restore.addEventListener('click', () => { actions.restore(); toggle.focus(); });

  /** @param {Reference} reference */
  const row = reference => {
    const remove = el('button', { type: 'button', className: 'secondary', textContent: 'Retirer', ariaLabel: `Retirer ${reference.name}` });
    remove.dataset.reference = reference.id;
    remove.addEventListener('click', () => {
      const at = [...list.children].findIndex(item => item.contains(remove));
      actions.remove(reference.id);
      const next = list.children[Math.min(at, list.children.length - 1)]?.querySelector('button');
      (next ?? restore).focus();
    });
    const prices = sortedPrices(reference);
    return el('li', {},
      el('div', {}, el('strong', { textContent: reference.name }), ' ',
        el('span', { className: 'hint', textContent: [reference.brand, reference.quantity].filter(Boolean).join(' · ') }),
        ...prices.map(p => el('p', {}, `${p.name} · ${mode[p.channel]} : `,
          el('strong', { textContent: p.price === null ? 'indisponible' : euros.format(p.price) }), p.unit ? ` · ${p.unit} ` : ' ', age(p.at)))),
      remove);
  };

  // What sits at the bottom of the window hides what is behind it: the page keeps the focus clear of it.
  new ResizeObserver(() => {
    document.documentElement.style.setProperty('--selection-h', `${element.offsetHeight}px`);
  }).observe(element);

  return {
    element,
    /** @param {readonly Reference[]} selection @param {boolean} restorable @param {string} message */
    show(selection, restorable, message) {
      element.hidden = !selection.length && !restorable;
      // A status is read out each time it is written: only when it says something new.
      const label = selectionLabel(selection.length);
      if (count.textContent !== label) count.textContent = label;
      if (notice.textContent !== message) notice.textContent = message;
      clear.hidden = toggle.hidden = !selection.length;
      restore.hidden = !restorable;
      if (!selection.length) unfold(false);
      // Prices may arrive while the visitor is in the list: they stay on the reference they were on.
      const on = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.reference : undefined;
      list.replaceChildren(...selection.map(row));
      if (on) [...list.querySelectorAll('button')].find(button => button.dataset.reference === on)?.focus();
    },
  };
}
