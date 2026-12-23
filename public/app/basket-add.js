// @ts-check
/* Putting what is ticked into the basket: as a new article, or to complete one that is already there. */
import { MAX_ARTICLES, MAX_NAME, addArticle, addReferences, articleName, hasRoom, likelyArticle, referenceLabel, suggestedName } from './basket.js';
import { changeBasket, savedBasket } from './basket-store.js';
import { el } from './dom.js';
import { MAX_REFERENCES } from './selection.js';

/** @typedef {import('./selection.js').Reference} Reference */

/** @param {(name: string, articles: number) => void} added Called once it is saved: the article's name, and what the basket holds now. */
export function addToBasket(added) {
  /** @type {readonly Reference[]} */
  let references = [];
  const title = el('h2', { id: 'add-title', textContent: 'Ajouter au panier' });
  const intro = el('p', {}), refusal = el('p', { className: 'refusal' });
  refusal.setAttribute('role', 'alert');
  const article = el('select', { id: 'add-article' }), name = el('input', { id: 'add-name', type: 'text', maxLength: MAX_NAME, autocomplete: 'off' });
  const where = el('p', {}, el('label', { htmlFor: article.id, textContent: 'Ranger dans' }), article);
  const naming = el('p', {}, el('label', { htmlFor: name.id, textContent: 'Nom de l’article' }), name);
  const cancel = el('button', { type: 'button', className: 'secondary', textContent: 'Annuler' });
  const form = el('form', {}, title, intro, where, naming, refusal,
    el('div', { className: 'actions' }, el('button', { type: 'submit', className: 'primary', textContent: 'Ajouter' }), cancel));
  const element = el('dialog', { className: 'sheet' }, form);
  element.setAttribute('aria-labelledby', title.id);

  const choose = () => {
    const one = references.length === 1, completing = article.value !== '';
    naming.hidden = completing;
    refusal.textContent = '';
    intro.textContent = completing ? (one ? 'Cette référence rejoint celles de l’article choisi : vous les jugez équivalentes.' : `Ces ${referenceLabel(references.length)} rejoignent celles de l’article choisi : vous les jugez toutes équivalentes.`)
      : one ? 'Cette référence devient un article de votre panier.' : `Ces ${referenceLabel(references.length)} deviennent un même article de votre panier : vous les jugez équivalentes.`;
  };
  article.addEventListener('change', choose);
  cancel.addEventListener('click', () => element.close());
  // The form fills the dialog: a click that lands on the dialog itself is a click around it.
  element.addEventListener('click', event => { if (event.target === element) element.close(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const id = article.value || crypto.randomUUID(), fresh = !article.value;
    let said = '', kept = '';
    const { basket, saved } = changeBasket(basket => {
      const known = basket.find(a => a.id === id);
      if (fresh && !articleName(name.value)) said = 'Donnez un nom à cet article.';
      else if (fresh && basket.length >= MAX_ARTICLES) said = `Le panier est limité à ${MAX_ARTICLES} articles.`;
      else if (!fresh && !known) said = 'Cet article n’est plus dans le panier. Choisissez-en un autre.';
      else if (known && !hasRoom(known, references)) said = `Un article est limité à ${MAX_REFERENCES} références.`;
      if (said) return basket;
      const next = fresh ? addArticle(basket, { id, name: name.value, references }) : addReferences(basket, id, references);
      kept = next.find(a => a.id === id)?.name ?? '';
      return next;
    });
    if (!saved) said = 'Enregistrement refusé par le navigateur. Le panier n’a pas changé.';
    refusal.textContent = said;
    if (said) { if (fresh) name.focus(); return; }
    element.close();
    added(kept, basket.length);
  });

  return {
    element,
    /** @param {readonly Reference[]} ticked @param {string} query What was searched. */
    open(ticked, query) {
      references = ticked;
      const basket = savedBasket(), proposed = suggestedName(query, ticked), likely = likelyArticle(basket, proposed, ticked);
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
