// @ts-check
/* Putting what is ticked into the basket: as a new article, or to complete one that is already there. */
import { MAX_ARTICLES, MAX_NAME, addArticle, addReferences, articleName, hasRoom, likelyArticle, referenceLabel, removeReferenceOf, setSearch, suggestedName } from './basket.js';
import { changeBasket, savedBasket } from './basket-store.js';
import { closeFromOutside, el } from './dom.js';
import { MAX_REFERENCES } from './selection.js';

/** @typedef {import('./selection.js').Reference} Reference */
/** @typedef {import('./basket.js').Basket} Basket */

/** @param {() => readonly Reference[]} ticked What is ticked now: a running search may renew its prices while the window is open.
 * @param {(name: string, articles: number, takeBack: (basket: Basket) => Basket) => void} added Called once it is saved:
 * the article's name, how many the basket holds, and what undoes it. */
export function addToBasket(ticked, added) {
  const title = el('h2', { id: 'add-title', textContent: 'Ajouter au panier' });
  const intro = el('p', { id: 'add-intro' }), refusal = el('p', { className: 'refusal' });
  refusal.setAttribute('role', 'alert');
  const article = el('select', { id: 'add-article' }), name = el('input', { id: 'add-name', type: 'text', maxLength: MAX_NAME, autocomplete: 'off' });
  const where = el('p', {}, el('label', { htmlFor: article.id, textContent: 'Ranger dans' }), article);
  const naming = el('p', {}, el('label', { htmlFor: name.id, textContent: 'Nom de l’article' }), name);
  const cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Annuler' });
  const form = el('form', {}, title, intro, where, naming, refusal,
    el('div', { className: 'actions' }, el('button', { type: 'submit', className: 'primary', textContent: 'Ajouter' }), cancel));
  const element = el('dialog', { className: 'sheet' }, form);
  /** What was searched to find what is ticked; empty when it is not known. */
  let searched = '';
  element.setAttribute('aria-labelledby', title.id);
  element.setAttribute('aria-describedby', intro.id);

  const choose = () => {
    const count = ticked().length, one = count === 1, completing = article.value !== '';
    naming.hidden = completing;
    refusal.textContent = '';
    intro.textContent = completing ? (one ? 'Cette référence rejoint celles de l’article choisi : vous les jugez équivalentes.' : `Ces ${referenceLabel(count)} rejoignent celles de l’article choisi : vous les jugez toutes équivalentes.`)
      : one ? 'Cette référence devient un article de votre panier.' : `Ces ${referenceLabel(count)} deviennent un même article de votre panier : vous les jugez équivalentes.`;
  };
  article.addEventListener('change', choose);
  cancel.addEventListener('click', () => element.close());
  closeFromOutside(element);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const id = article.value || crypto.randomUUID(), fresh = !article.value, references = ticked();
    let said = '', kept = '';
    /** What the article opened on before. @type {string | undefined} */
    let before;
    /** What was not in the article yet. @type {string[]} */
    let brought = [];
    const { basket, saved } = changeBasket(basket => {
      const known = basket.find(a => a.id === id);
      if (!references.length) said = 'Plus rien n’est coché dans la recherche.';
      else if (fresh && !articleName(name.value)) said = 'Donnez un nom à cet article.';
      else if (fresh && basket.length >= MAX_ARTICLES) said = `Le panier est limité à ${MAX_ARTICLES} articles.`;
      else if (!fresh && !known) said = 'Cet article n’est plus dans le panier. Choisissez-en un autre.';
      else if (known && !hasRoom(known, references)) said = `Un article est limité à ${MAX_REFERENCES} références.`;
      if (said) return basket;
      brought = references.map(r => r.id).filter(reference => !known?.references.some(r => r.id === reference));
      before = known?.search;
      const filled = fresh ? addArticle(basket, { id, name: name.value, references }) : addReferences(basket, id, references), next = searched ? setSearch(filled, id, searched) : filled;
      kept = next.find(a => a.id === id)?.name ?? '';
      return next;
    });
    if (!saved) said = 'Enregistrement refusé par le navigateur. Le panier n’a pas changé.';
    refusal.textContent = said;
    if (said) { if (fresh) name.focus(); return; }
    element.close();
    added(kept, basket.length, now => setSearch(brought.reduce((all, reference) => removeReferenceOf(all, id, reference), now), id, before));
  });

  return {
    element,
    /** @param {string} query What was searched to find them; empty when it is not known. */
    open(query) {
      searched = query.trim();
      const basket = savedBasket(), proposed = suggestedName(query, ticked()), likely = likelyArticle(basket, proposed, ticked());
      article.replaceChildren(el('option', { value: '', textContent: 'Un nouvel article' }), ...basket.map(a => el('option', { value: a.id, textContent: `${a.name} (${referenceLabel(a.references.length)})` })));
      article.value = likely?.id ?? '';
      where.hidden = !basket.length;
      name.value = proposed;
      choose();
      element.showModal();
      if (naming.hidden) article.focus(); else name.select();
    },
  };
}
