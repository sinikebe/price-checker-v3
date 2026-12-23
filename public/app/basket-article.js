// @ts-check
/* One article of the basket, opened: its name, its references with the prices read for them, and the way
 * to take them out. */
import { MAX_NAME, articleName, storesWithoutPrice } from './basket.js';
import { closeFromOutside, el } from './dom.js';
import { modeName, referenceItem } from './reference-item.js';

/** @typedef {import('./basket.js').Article} Article */
/** @typedef {import('./stores.js').Store} Store */

/** What was just done, and the way to undo it. @param {string} id @param {() => void} undo */
export function undoLine(id, undo) {
  const said = el('p', { id }), button = el('button', { type: 'button', className: 'secondary', textContent: 'Rétablir', hidden: true });
  said.setAttribute('role', 'status');
  button.setAttribute('aria-describedby', id);
  button.addEventListener('click', undo);
  return {
    element: el('div', { className: 'undo-line' }, said, button), button,
    /** @param {string} message @param {boolean} undoable */
    say(message, undoable) { if (said.textContent !== message) said.textContent = message; button.hidden = !undoable; },
  };
}

/** @param {{rename: (id: string, name: string) => void, removeReference: (id: string, reference: string) => void, removeArticle: (id: string) => void, undo: () => void}} actions */
export function articleSheet(actions) {
  /** @type {Article | null} */
  let shown = null;
  /** @type {readonly Store[]} */
  let stores = [];
  const title = el('h2', { id: 'article-title', textContent: 'Article du panier' });
  const close = el('button', { type: 'button', className: 'settings-close', ariaLabel: 'Fermer', textContent: '×' });
  const name = el('input', { id: 'article-name', type: 'text', maxLength: MAX_NAME, autocomplete: 'off', enterKeyHint: 'done' });
  const list = el('ul', { className: 'selection-list' }), unseen = el('span', {}), search = el('a', { textContent: 'Chercher cet article' });
  const missing = el('p', { className: 'hint' }, unseen, search);
  list.setAttribute('role', 'list');
  const buttons = () => [...list.querySelectorAll('button')];
  const undo = undoLine('article-undone', () => {
    const before = new Set(buttons().map(button => button.dataset.reference));
    actions.undo();
    const back = buttons().find(button => !before.has(button.dataset.reference));
    if (back || undo.button.hidden) (back ?? close).focus();
  });
  const remove = el('button', { type: 'button', className: 'secondary', textContent: 'Supprimer l’article' });
  const form = el('form', {}, el('p', {}, el('label', { htmlFor: name.id, textContent: 'Nom de l’article' }), name));
  const element = el('dialog', { className: 'sheet' }, el('div', {}, el('header', {}, title, close), form, list, undo.element, missing, el('div', { className: 'actions' }, remove)));
  element.setAttribute('aria-labelledby', title.id);

  const rename = () => {
    if (!shown) return;
    const typed = articleName(name.value);
    if (typed && typed !== shown.name) actions.rename(shown.id, typed);
    else name.value = shown.name;
  };
  name.addEventListener('change', rename);
  form.addEventListener('submit', event => { event.preventDefault(); rename(); name.blur(); });
  close.addEventListener('click', () => element.close());
  closeFromOutside(element);
  // Closed with a name still being typed: it counts.
  element.addEventListener('close', () => { rename(); shown = null; });
  remove.addEventListener('click', () => { const id = shown?.id; shown = null; if (id) actions.removeArticle(id); });

  /** The references on screen, to redraw them only when they change: a click that ends the typing of a name must
   * find its button where it was. */
  let drawn = '';
  /** @param {boolean} [again] Even if they are the same: their ages may have changed. */
  const draw = (again = false) => {
    const article = shown;
    if (!article) return;
    const references = JSON.stringify(article.references);
    if (again || references !== drawn) {
      drawn = references;
      const on = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.reference : undefined;
      list.replaceChildren(...article.references.map((reference, at) => referenceItem(reference, () => {
        actions.removeReference(article.id, reference.id);
        if (element.open) (buttons()[Math.min(at, list.children.length - 1)] ?? close).focus();
      })));
      if (on) buttons().find(button => button.dataset.reference === on)?.focus();
    }
    const without = storesWithoutPrice(article, stores).map(store => `${store.name} (${modeName[store.channel]})`);
    missing.hidden = !without.length;
    unseen.textContent = `Aucun prix lu chez ${without.join(', ')}. `;
    search.href = `/produits?q=${encodeURIComponent(article.name)}`;
  };
  // The page may have stayed open for days: ages are worked out again when the visitor comes back to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(true); });

  return {
    element, undo,
    /** @param {Article} article @param {readonly Store[]} chosen */
    open(article, chosen) {
      stores = chosen; drawn = ''; this.show(article);
      name.value = article.name;
      if (!element.open) element.showModal();
      // The name is there to be changed, not first: a phone would open its keyboard.
      close.focus();
    },
    /** The same article, changed here or in another tab; null when it is gone. @param {Article | null} article */
    show(article) {
      if (!article) { shown = null; if (element.open) element.close(); return; }
      // What is being typed stays.
      if (shown && name.value === shown.name) name.value = article.name;
      shown = article;
      draw();
    },
    /** @returns {string | undefined} */
    get id() { return shown?.id; },
  };
}
