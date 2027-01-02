// @ts-check
/* A look at the prices of something that is not in the list: the same products as for an article, cheapest first, without boxes.
 * The first product stands right under the words, where it is seen without scrolling. */
import { MAX_ITEMS, addItem, itemName } from './items.js';
import { el } from './dom.js';
import { searchKey } from './price-cache.js';
import { PER, arrange } from './product-line.js';
import { WHY, columnsOf, credit, found, onWidth, productList, progress, roomy, searching, steady, unanswered, write } from './product-list.js';
import { lookItem } from './session.js';
import { ignoreSecondTap } from './steps-view.js';
import { some } from './words.js';

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} go @returns {import('./app.js').View} */
export function make(session, go) {
  /** What is looked at, as the stores are asked for it. */
  let words = '', item = lookItem('');
  /** @type {import('./product-line.js').Placed | null} */
  let placed = null;
  /** Whether the stores are still to ask, once they can be. */
  let wanted = false;
  let sorting = '', enriched = '', refusal = '', said = '', reading = false;

  const back = el('a', { className: 'plain article-back', href: '/' }, '‹\u00a0Ma liste');
  const title = el('h1', { tabIndex: -1 }), lead = el('p', { className: 'lead' }), state = el('p', { className: 'lead' });
  state.setAttribute('role', 'status');
  const list = productList(), source = credit();
  const element = el('div', { className: 'article-view' }, back, title, el('div', { className: 'article-top' }, lead, state), list.element, source);

  const add = el('button', { type: 'button', className: 'primary', textContent: 'Ajouter à ma liste' }), there = el('a', { className: 'primary', textContent: 'Voir dans ma liste' });
  const again = el('button', { type: 'button', className: 'secondary', textContent: 'Chercher les prix' }), stop = el('button', { type: 'button', className: 'secondary', textContent: 'Arrêter' });
  const stores = el('a', { className: 'primary', href: '#magasins', textContent: 'Choisir mes magasins' });
  const bar = el('div', {}, stores, add, there, again, stop);
  const still = steady(element);

  const ask = async () => {
    const asked = words;
    wanted = false; refusal = '';
    const why = await session.search({ items: [item] });
    // The search of the list goes first: these prices are asked for when it ends.
    if (why === 'busy') wanted = true;
    if (asked === words) { refusal = WHY[why] ?? ''; update(); }
  };
  again.addEventListener('click', event => { ignoreSecondTap(event); title.focus({ preventScroll: true }); void ask(); });
  stop.addEventListener('click', event => { ignoreSecondTap(event); wanted = false; session.stop(); title.focus({ preventScroll: true }); });
  add.addEventListener('click', () => {
    const id = crypto.randomUUID(), items = session.change(all => addItem(all, id, words));
    if (items.some(other => other.id === id)) { go(`article=${encodeURIComponent(id)}`); return; }
    said = items.length >= MAX_ITEMS ? `La liste est limitée à ${MAX_ITEMS} articles.` : '';
    update();
  });

  const draw = () => {
    const { shown, unit, lines, keys } = found(session, item), busy = searching(session, item), products = lines.size, noStores = !session.stores.length;
    const frozen = busy && !!placed && placed.top.length + placed.rest.length + placed.away.length + placed.out.length > 0, order = JSON.stringify([keys, frozen]);
    if (order !== sorting) { sorting = order; placed = arrange(placed, { ...keys, kept: [] }, new Set(), frozen); }
    const seen = JSON.stringify(shown.map(({ store, result }) => [store.key, result.observedAt, result.items.length]));
    if (seen !== enriched) { enriched = seen; session.enrich(shown); }

    write(title, words || 'Voir des prix');
    const count = keys.main.length + keys.more.length, sure = some(count, 'produit'), todo = !!words && !noStores && session.todo([item]) > 0;
    write(lead, !words ? 'Écrivez au moins deux caractères dans «\u00a0Ma liste\u00a0».' : noStores ? 'Choisissez vos magasins pour voir les prix.'
      : products ? `${count ? sure : some(products, 'produit')}, du moins cher ${unit ? `${PER[unit]} ` : ''}au plus cher.`
      : shown.length && !busy && !wanted ? `Rien trouvé dans ${some(shown.length, 'magasin')}.` : '');
    write(state, said || (busy ? `${progress(session)}${products ? ` ${sure} déjà.` : ''}` : wanted ? 'Une recherche est en cours\u00a0: ces prix viennent ensuite.' : [refusal, unanswered(session)].filter(Boolean).join(' ')));
    lead.hidden = busy && !said;
    const stand = columnsOf(session, shown);
    list.show({ lines, placed: placed ?? { top: [], rest: [], away: [], out: [] }, columns: stand, table: roomy(element, stand), name: words });
    source.hidden = ![...lines.values()].some(line => line.score);

    const known = session.items.find(other => searchKey(other.name) === searchKey(words));
    stores.hidden = !noStores || !words;
    add.hidden = !words || !!known; there.hidden = !known;
    if (known) there.href = `#article=${encodeURIComponent(known.id)}`;
    for (const button of [add, there]) button.className = noStores ? 'secondary' : 'primary';
    stop.hidden = !busy;
    again.hidden = busy || wanted || reading || !todo || !!session.running;
  };
  const update = () => {
    // The stores are asked as soon as nothing else is.
    if (wanted && !session.running) void ask();
    still(draw);
  };
  onWidth(element, update);

  return {
    element, bar, update,
    title: () => (words ? `Prix\u00a0: ${words}` : 'Voir des prix'),
    open(param, from) {
      words = itemName(param); item = lookItem(words);
      placed = null; sorting = enriched = refusal = said = ''; list.fold();
      // Nothing is asked twice in a day, nor without the visitor asking: when the page is loaded on this address, a button waits.
      const asked = words;
      wanted = false; reading = !!words;
      if (words) void session.read(item).then(() => {
        if (asked !== words) return;
        reading = false; wanted = from !== null && session.stores.length > 0 && session.todo([item]) > 0;
        update();
      });
      update();
    },
  };
}
