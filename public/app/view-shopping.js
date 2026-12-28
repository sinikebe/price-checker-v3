// @ts-check
/* « Mes courses »: what to take in each store of the way chosen in « Où acheter », or the whole list when the address names no
 * store, as lines to tick while shopping. The whole list needs no price: it serves on a phone without the extension. What is ticked
 * stays in its place, struck through, and is said of the article, for all those who share the list. */
import { el, place } from './dom.js';
import { setTaken } from './items.js';
import { needLabel } from './quantity.js';
import { BRANDS } from './retailers.js';
import { plan, routeStores } from './shopping.js';
import { ignoreSecondTap } from './steps-view.js';
import { areaOf, storeId } from './stores.js';
import { REASONS, naming, price, priceLink, productLabel, put } from './view-where.js';
import { undoLine } from './undo-line.js';
import { isShared, shareState } from './view-share.js';
import { modeName, some } from './words.js';

/** @typedef {import('./totals.js').Line} Line */
/** @typedef {import('./stores.js').Store} Store */

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} _go @param {import('./view-share.js').Sharing} sharing
 * @returns {import('./app.js').View} */
export function make(session, _go, sharing) {
  const title = el('h1', { tabIndex: -1 }), back = el('a', { className: 'plain where-back', href: '#ou-acheter' }, el('span', { ariaHidden: 'true', textContent: '‹\u00a0' }), 'Où acheter');
  const said = el('p', { className: 'where-said' }), sections = el('div', { className: 'where-shops' });
  const lacking = el('p', { className: 'hint' }), clear = el('button', { type: 'button', className: 'secondary', textContent: 'Tout décocher' });
  const foot = el('div', { className: 'where-notes' }, lacking, el('p', { className: 'hint', textContent: 'Hors livraison, minimum de commande et cartes de fidélité.' }));
  const all = el('ul', { className: 'stack' });
  all.setAttribute('role', 'list');
  const shared = el('p', { className: 'hint' });
  /** What « Tout décocher » unticked: for everybody, when the list is shared. */
  let unticked = new Set();
  const undo = undoLine('shopping-said', () => { session.change(items => setTaken(items, unticked, true)); undo.say('Coches rétablies.'); update(); title.focus({ preventScroll: true }); });
  const element = el('div', {}, title, back, said, shared, undo.element, sections, all, clear, foot), bar = el('div', {});

  let param = '';
  /** @type {Map<string, {element: HTMLElement, head: HTMLElement, sum: HTMLElement, list: HTMLElement}>} */
  let shops = new Map();
  /** Each line by its article and store.
   * @type {Map<string, {element: HTMLElement, box: HTMLInputElement, name: HTMLElement, note: HTMLElement, cost: HTMLElement, said: string}>} */
  let rows = new Map();
  /** @type {Map<string, HTMLAnchorElement>} */
  let sites = new Map();
  /** The articles on screen. @type {Set<string>} */
  let shown = new Set();

  /** @param {string} key @param {string} id The article. */
  const rowOf = (key, id) => {
    const known = rows.get(key);
    if (known) return known;
    const box = el('input', { type: 'checkbox' }), name = el('span', { className: 'row-name' }), note = el('span', { className: 'row-note' }), cost = el('span', { className: 'where-seen' });
    const row = el('li', { className: 'row where-item' }, el('label', { className: 'where-tick' }, box, el('span', { className: 'row-main' }, name, note)), cost);
    box.addEventListener('change', () => { session.change(items => setTaken(items, new Set([id]), box.checked)); update(); });
    return { element: row, box, name, note, cost, said: '' };
  };

  /** The whole list, whatever is known of its prices. */
  const drawAll = () => {
    const { items } = session, nextRows = new Map(), done = items.filter(({ taken }) => taken).length;
    put(title, 'Mes courses'); put(back.lastChild ?? back, 'Ma liste'); back.href = '/';
    put(said, !items.length ? 'Votre liste est vide.' : `${done} sur ${some(items.length, 'article')}`);
    place(all, items.map(item => {
      const key = `all ${item.id}`, row = rowOf(key, item.id), [first, ...others] = item.chosen ? item.references : [];
      put(row.name, `${item.name}${item.need ? `, ${needLabel(item.need)}` : ''}`);
      put(row.note, !first ? '' : `${[first.name, first.quantity].filter(Boolean).join(', ')}${others.length ? `, ou ${some(others.length, 'autre produit', 'autres produits')}` : ''}`);
      row.note.hidden = !first; row.box.checked = !!item.taken; row.element.toggleAttribute('data-done', !!item.taken);
      nextRows.set(key, row);
      return row.element;
    }));
    rows = nextRows; shown = new Set(items.map(({ id }) => id));
    clear.hidden = !done;
  };

  const update = () => {
    const whole = !param;
    all.hidden = !whole; sections.hidden = foot.hidden = whole; bar.hidden = whole;
    shared.hidden = !isShared(sharing); put(shared, `Liste partagée · ${shareState(sharing)}`);
    put(clear, isShared(sharing) ? 'Tout décocher, pour tous' : 'Tout décocher');
    if (whole) { drawAll(); return; }
    const { items, stores } = session, named = routeStores(param, stores);
    back.href = '#ou-acheter';
    const { trips, missing } = named ? plan(items, named, stores) : { trips: [], missing: [] }, going = trips.filter(({ lines }) => lines.length), name = naming(stores);
    put(title, going.length === 1 ? name(going[0].store) : 'Mes courses');
    put(said, !named ? 'Cette adresse ne correspond plus à vos magasins.' : !items.length ? 'Votre liste est vide.' : !going.length ? 'Aucun prix à compter ici pour le moment.' : '');
    put(back.lastChild ?? back, !named || !going.length ? 'Revenir à «\u00a0Où acheter\u00a0»' : 'Où acheter');

    const nextShops = new Map(), nextRows = new Map(), nextSites = new Map();
    shown = new Set();
    let done = 0;
    for (const { store, lines, cents, about } of going) {
      const id = storeId(store), shop = shops.get(id) ?? (() => {
        const head = el('h2', {}), sum = el('p', { className: 'hint' }), list = el('ul', { className: 'stack' });
        list.setAttribute('role', 'list');
        return { element: el('section', { className: 'where-shop' }, head, sum, list), head, sum, list };
      })();
      put(shop.head, name(store)); shop.head.hidden = going.length === 1;
      put(shop.sum, `${`${modeName[store.channel]} ${areaOf(store)}`.trim()} · ${some(lines.length, 'article')} · ${price(cents, about)}`);
      place(shop.list, lines.map(line => {
        const { id: article } = line.article, key = JSON.stringify([article, id]), row = rowOf(key, article), { product, packs } = productLabel(line), on = items.some(item => item.id === article && !!item.taken);
        put(row.name, product); put(row.note, [line.article.name, packs].filter(Boolean).join(' · '));
        row.box.checked = on; row.element.toggleAttribute('data-done', on);
        if (on) done++;
        // The link is made again only when it leads elsewhere or says another price: it keeps the focus otherwise.
        const now = `${line.cents} ${line.seen.url ?? ''} ${name(store)}`;
        if (row.said !== now) {
          const held = row.cost.contains(document.activeElement), link = priceLink(line, name(store));
          row.cost.replaceChildren(link); row.said = now;
          if (held) link.focus({ preventScroll: true });
        }
        nextRows.set(key, row); shown.add(line.article.id);
        return row.element;
      }));
      nextShops.set(id, shop);
    }
    shops = nextShops; rows = nextRows;
    place(sections, [...shops.values()].map(shop => shop.element));
    sections.hidden = !going.length; clear.hidden = !done; foot.hidden = !going.length;
    lacking.replaceChildren(...(missing.length ? ['Pas dans ces courses\u00a0: ', ...missing.flatMap(({ article, why }, at) => [at ? ', ' : '',
      el('a', { className: 'where-check', href: `#article=${encodeURIComponent(article.id)}`, textContent: article.name }), ` (${REASONS[why]})`]), '.'] : []));
    lacking.hidden = !missing.length;

    // The site of each store, while they are few: three buttons would hide the list.
    const origins = going.length > 2 ? [] : going.flatMap(({ store }) => { const origin = BRANDS.find(({ id }) => id === store.brand)?.origin; return origin ? [{ store, origin }] : []; });
    for (const { store, origin } of origins.filter(({ origin: one }, at) => origins.findIndex(other => other.origin === one) === at)) {
      const link = sites.get(origin) ?? el('a', { className: 'secondary', href: origin, target: '_blank', rel: 'noopener noreferrer' }, el('span', {}), el('span', { ariaHidden: 'true', textContent: '\u00a0↗' }));
      put(/** @type {Node} */ (link.firstChild), origins.length > 1 ? `Ouvrir le site ${name(store)}` : 'Ouvrir le site du magasin');
      link.title = 'S’ouvre dans un nouvel onglet';
      nextSites.set(origin, link);
    }
    sites = nextSites;
    place(bar, [...sites.values()]);
  };
  clear.addEventListener('click', event => {
    ignoreSecondTap(event);
    unticked = new Set(session.items.filter(({ id, taken }) => taken && shown.has(id)).map(({ id }) => id));
    session.change(items => setTaken(items, unticked, false)); update();
    undo.say(`${some(unticked.size, 'article')} décoché${unticked.size > 1 ? 's' : ''}${isShared(sharing) ? ', pour tous' : ''}.`, true); undo.button.focus();
  });

  return { element, bar, title: () => title.textContent || 'Mes courses', open(what) { param = what; undo.say(''); update(); }, update };
}
