// @ts-check
/* One article of the basket, opened: its name, the quantity wanted, its references with the prices read for
 * them, and the way to take them out. */
import { MAX_NAME, articleName, storesWithoutPrice } from './basket.js';
import { contentLine, needForm } from './basket-quantity.js';
import { closeFromOutside, el } from './dom.js';
import { amountLabel, contentOf, packagesFor } from './quantity.js';
import { euros, modeName, referenceItem } from './reference-item.js';

/** @typedef {import('./basket.js').Article} Article */
/** @typedef {import('./stores.js').Store} Store */
/** @typedef {import('./quantity.js').Unit} Unit */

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

/** What one price comes to for the quantity wanted: whole packages, and what is really paid.
 * @param {import('./quantity.js').Need} need @param {import('./quantity.js').Content} content @param {import('./selection.js').SeenPrice} seen */
function packages(need, content, seen) {
  const bought = packagesFor(need, content, seen);
  if (!bought) return content.disputed.has(seen.store) && seen.price !== null ? el('span', { className: 'packages', textContent: 'Non calculé\u00a0: contenu à préciser.' }) : '';
  return el('span', { className: 'packages' }, `${content.about ? 'environ ' : ''}${bought.count.toLocaleString('fr-FR')} ${bought.count > 1 ? 'contenants' : 'contenant'} (${amountLabel(bought.milli, need.unit)})\u00a0: `,
    el('strong', { textContent: euros.format(bought.cents / 100) }));
}

/** `need` and `holds` save what was typed and return why when they could not.
 * @param {{rename: (id: string, name: string) => void, need: (id: string, raw: string, unit: Unit) => string,
 *   holds: (id: string, reference: string, raw: string, unit: Unit) => string, removeReference: (id: string, reference: string) => void, removeArticle: (id: string) => void, undo: () => void}} actions */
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
  const buttons = () => /** @type {HTMLButtonElement[]} */ ([...list.querySelectorAll('button[data-reference]')]);
  const undo = undoLine('article-undone', () => {
    const before = new Set(buttons().map(button => button.dataset.reference));
    actions.undo();
    const back = buttons().find(button => !before.has(button.dataset.reference));
    if (back || undo.button.hidden) (back ?? close).focus();
  });
  const remove = el('button', { type: 'button', className: 'secondary', textContent: 'Supprimer l’article' });
  const form = el('form', {}, el('p', {}, el('label', { htmlFor: name.id, textContent: 'Nom de l’article' }), name));
  /** What a package of each reference holds, by reference and unit. @type {Map<string, ReturnType<typeof contentLine>>} */
  const lines = new Map();
  const keepAnswers = () => { for (const line of [...lines.values()]) line.keep(); };
  // Another unit asks other questions: what was being answered is saved first.
  const need = needForm((raw, unit) => { keepAnswers(); return shown ? actions.need(shown.id, raw, unit) : ''; });
  const element = el('dialog', { className: 'sheet' }, el('div', {}, el('header', {}, title, close), form, need.element, list, undo.element, missing, el('div', { className: 'actions' }, remove)));
  element.setAttribute('aria-labelledby', title.id);

  const rename = () => {
    if (!shown) return;
    const typed = articleName(name.value);
    if (typed && typed !== shown.name) actions.rename(shown.id, typed);
    else name.value = shown.name;
  };
  /** What is typed and not saved yet counts when the visitor leaves the article. */
  const keep = () => { rename(); keepAnswers(); need.keep(); };
  name.addEventListener('change', rename);
  form.addEventListener('submit', event => { event.preventDefault(); rename(); name.blur(); });
  close.addEventListener('click', () => element.close());
  closeFromOutside(element);
  element.addEventListener('close', () => { keep(); shown = null; });
  search.addEventListener('click', keep);
  remove.addEventListener('click', () => { const id = shown?.id; shown = null; if (id) actions.removeArticle(id); });

  /** The references on screen, to redraw them only when they change: a click that ends the typing of a name must
   * find its button where it was. */
  let drawn = '';
  /** @param {boolean} [again] Even if they are the same: their ages may have changed. */
  const draw = (again = false) => {
    const article = shown;
    if (!article) return;
    const references = JSON.stringify([article.need, article.references]);
    if (again || references !== drawn) {
      drawn = references;
      const active = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
      const place = active ? [...list.children].findIndex(item => item.contains(active)) : -1;
      const { need: wanted } = article, before = new Map(lines), scrolled = element.scrollTop;
      lines.clear();
      list.replaceChildren(...article.references.map((reference, at) => {
        /** @type {Parameters<typeof referenceItem>[2]} */
        let more;
        if (wanted) {
          const key = JSON.stringify([wanted.unit, reference.id]), content = contentOf(reference, wanted.unit);
          const line = before.get(key) ?? contentLine(wanted.unit, (raw, unit) => (shown ? actions.holds(shown.id, reference.id, raw, unit) : ''));
          line.show(reference, content);
          lines.set(key, line);
          more = { content: line.element, packages: seen => packages(wanted, content, seen) };
        }
        return referenceItem(reference, () => {
          actions.removeReference(article.id, reference.id);
          if (element.open) (buttons()[Math.min(at, list.children.length - 1)] ?? close).focus();
        }, more);
      }));
      // Emptied for a moment, the list let the window scroll back up.
      element.scrollTop = scrolled;
      // A line that is kept gets its focus back; one that is gone leaves it to its reference.
      if (active) {
        const back = active.isConnected ? active : buttons().find(button => button.dataset.reference === active.dataset.reference);
        back?.focus({ preventScroll: true });
        if (!list.contains(document.activeElement)) buttons()[Math.min(place, list.children.length - 1)]?.focus({ preventScroll: true });
      }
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
      stores = chosen; drawn = ''; lines.clear();
      name.value = article.name;
      need.show(article, true);
      this.show(article);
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
      need.show(article, false);
      draw();
    },
    /** @returns {string | undefined} */
    get id() { return shown?.id; },
  };
}
