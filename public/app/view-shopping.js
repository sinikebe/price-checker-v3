// @ts-check
/* « Mes courses »: what to take in each store of the way chosen in « Où acheter », as a list to tick while shopping. What is
 * ticked stays in its place, struck through, and is kept on the device. */
import { el, place } from './dom.js';
import { BRANDS } from './retailers.js';
import { BOUGHT_KEY, boughtKey, isBought, plan, routeStores, tick, untickAll } from './shopping.js';
import { saveBought, savedBought } from './shopping-store.js';
import { ignoreSecondTap } from './steps-view.js';
import { areaOf, storeId } from './stores.js';
import { REASONS, naming, price, priceLink, productLabel, put } from './view-where.js';
import { modeName, some } from './words.js';

/** @typedef {import('./totals.js').Line} Line */
/** @typedef {import('./stores.js').Store} Store */

/** @param {import('./session.js').Session} session @param {import('./app.js').Go} _go @returns {import('./app.js').View} */
export function make(session, _go) {
  const title = el('h1', { tabIndex: -1 }), back = el('a', { className: 'plain where-back', href: '#ou-acheter' }, el('span', { ariaHidden: 'true', textContent: '‹\u00a0' }), 'Où acheter');
  const said = el('p', { className: 'where-said' }), sections = el('div', { className: 'where-shops' });
  const lacking = el('p', { className: 'hint' }), clear = el('button', { type: 'button', className: 'secondary', textContent: 'Tout décocher' });
  const foot = el('div', { className: 'where-notes' }, lacking, el('p', { className: 'hint', textContent: 'Hors livraison, minimum de commande et cartes de fidélité.' }));
  const element = el('div', {}, title, back, said, sections, clear, foot), bar = el('div', {});

  let param = '';
  /** @type {Map<string, {element: HTMLElement, head: HTMLElement, sum: HTMLElement, list: HTMLElement}>} */
  let shops = new Map();
  /** Each line by its article, product and store: another product is another line, not ticked.
   * @type {Map<string, {element: HTMLElement, box: HTMLInputElement, name: HTMLElement, note: HTMLElement, cost: HTMLElement, said: string}>} */
  let rows = new Map();
  /** @type {Map<string, HTMLAnchorElement>} */
  let sites = new Map();
  /** The articles on screen. @type {Set<string>} */
  let shown = new Set();

  /** @param {string} key @param {Line} line */
  const rowOf = (key, line) => {
    const known = rows.get(key);
    if (known) return known;
    const box = el('input', { type: 'checkbox' }), name = el('span', { className: 'row-name' }), note = el('span', { className: 'row-note' }), cost = el('span', { className: 'where-seen' });
    const row = el('li', { className: 'row where-item' }, el('label', { className: 'where-tick' }, box, el('span', { className: 'row-main' }, name, note)), cost);
    // The latest line of this article is ticked: its price may have changed since the row was made.
    box.addEventListener('change', () => { saveBought(tick(savedBought(), boughtKey(line), box.checked)); update(); });
    return { element: row, box, name, note, cost, said: '' };
  };

  const update = () => {
    const { items, stores } = session, named = routeStores(param, stores), bought = savedBought();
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
        const key = JSON.stringify(boughtKey(line)), row = rowOf(key, line), { product, packs } = productLabel(line), on = isBought(bought, boughtKey(line), line.reference.numbers);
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
  clear.addEventListener('click', event => { ignoreSecondTap(event); saveBought(untickAll(savedBought(), shown)); update(); title.focus({ preventScroll: true }); });
  // Ticked in another tab, on the same device.
  addEventListener('storage', ({ key }) => { if ((key === BOUGHT_KEY || key === null) && element.isConnected) update(); });

  return { element, bar, title: () => title.textContent || 'Mes courses', open(what) { param = what; update(); }, update };
}
