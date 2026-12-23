// @ts-check
/* One article of the basket, opened: its name, its references with the prices read for them, and the way
 * to take them out. */
import { MAX_NAME, articleName, storesWithoutPrice } from './basket.js';
import { el } from './dom.js';
import { modeName, referenceItem } from './reference-item.js';

/** @typedef {import('./basket.js').Article} Article */
/** @typedef {import('./stores.js').Store} Store */

/** What was just done, and the way to undo it. @param {() => void} undo */
export function undoLine(undo) {
  const said = el('p', {}), button = el('button', { type: 'button', className: 'secondary', textContent: 'Rétablir', hidden: true });
  said.setAttribute('role', 'status');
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
  const list = el('ul', { className: 'selection-list' }), missing = el('p', { className: 'hint' });
  list.setAttribute('role', 'list');
  const undo = undoLine(() => { actions.undo(); name.focus(); });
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
  element.addEventListener('click', event => { if (event.target === element) element.close(); });
  // Closed with a name still being typed: it counts.
  element.addEventListener('close', () => { rename(); shown = null; });
  remove.addEventListener('click', () => { const id = shown?.id; shown = null; if (id) actions.removeArticle(id); });

  const draw = () => {
    const article = shown;
    if (!article) return;
    const on = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement).dataset.reference : undefined;
    list.replaceChildren(...article.references.map((reference, at) => referenceItem(reference, () => {
      actions.removeReference(article.id, reference.id);
      if (element.open) (list.children[Math.min(at, list.children.length - 1)]?.querySelector('button') ?? close).focus();
    })));
    if (on) [...list.querySelectorAll('button')].find(button => button.dataset.reference === on)?.focus();
    const without = storesWithoutPrice(article, stores).map(store => `${store.name} (${modeName[store.channel]})`);
    missing.replaceChildren(...(without.length ? [`Aucun prix lu chez ${without.join(', ')}. `,
      el('a', { href: `/produits?q=${encodeURIComponent(article.name)}`, textContent: 'Chercher cet article' })] : []));
  };
  // The page may have stayed open for days: ages are worked out again when the visitor comes back to it.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) draw(); });

  return {
    element, undo,
    /** @param {Article} article @param {readonly Store[]} chosen */
    open(article, chosen) {
      stores = chosen; undo.say('', false); this.show(article);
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
